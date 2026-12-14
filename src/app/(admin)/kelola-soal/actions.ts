
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Pool, PoolConnection } from "mysql2/promise";
import ExcelJS from "exceljs";
import { logAdminActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { isQuestionDay } from "@/lib/exam-days";
import { parseKeywordText, type KeywordWeight } from "@/lib/keywords";
import {
  QuestionImageException,
  removeQuestionImage,
  storeQuestionImage,
} from "@/lib/question-image";
import { requireRole } from "@/lib/session";
import { normalizeTableConfig, type TableConfig } from "@/lib/table-question";
import { SIMPLE_TABLE_PRESET } from "@/lib/table-question";

const CHOICE_FIELDS = [
  "pilihan_a",
  "pilihan_b",
  "pilihan_c",
  "pilihan_d",
] as const;

type QuestionType = "esai" | "pilihan_ganda" | "upload" | "tabel";
type ExamType = "pretest" | "posttest";

export type BulkState = { ok: boolean; message: string } | null;

type ImageError = "gambar-tipe" | "gambar-ukuran" | "gambar-gagal";
type ImageResult = string[] | ImageError;

type ExistingQuestion = {
  gambar: string | null;
  gambar_list: string | null;
  day: string;
};

async function questionColumn() {
  const [rows] = await db.execute(
    "SELECT column_name AS name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='soal' AND column_name IN ('pertanyaan','pertanyaaan')"
  );

  const columns = (rows as Array<{ name: string }>).map((row) => row.name);

  return columns.includes("pertanyaan") ? "pertanyaan" : "pertanyaaan";
}

/**
 * Mengambil daftar gambar dari database.
 * Mendukung soal lama yang hanya mempunyai kolom gambar.
 */
function parseImageList(
  gambar: string | null,
  gambarList: string | null
): string[] {
  if (gambarList) {
    try {
      const parsed: unknown = JSON.parse(gambarList);

      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (item): item is string =>
            typeof item === "string" && item.trim().length > 0
        );

        if (valid.length > 0) return [...new Set(valid)];
      }
    } catch {
      // Jika JSON lama tidak valid, gunakan gambar utama.
    }
  }

  return gambar ? [gambar] : [];
}

type Normalized =
  | {
      error:
        | "invalid"
        | "invalid-day"
        | "invalid-tes"
        | "pg-lengkap"
        | "pg-kunci"
        | "keyword-bobot"
        | "tabel-kosong";
    }
  | {
      error: "";
      day: string;
      jenisTes: ExamType;
      noSoal: number;
      pertanyaan: string;
      keywords: string;
      keywordList: KeywordWeight[];
      bobot: number;
      waktuSoal: number;
      jenis: QuestionType;
      choices: string[];
      answerKey: string;
      tableConfig: TableConfig | null;
    };

function normalizeKeywords(
  input: Record<string, unknown>,
  bobot: number
): KeywordWeight[] {
  if (Array.isArray(input.keyword_list)) {
    return (input.keyword_list as Array<Record<string, unknown>>)
      .map((item) => ({
        kata_kunci: String(item?.kata_kunci ?? "").trim(),
        bobot: Number(item?.bobot),
      }))
      .filter((item) => item.kata_kunci)
      .map((item) => ({
        kata_kunci: item.kata_kunci,
        bobot:
          Number.isFinite(item.bobot) && item.bobot > 0
            ? Math.round(item.bobot * 100) / 100
            : 1,
      }));
  }

  return parseKeywordText(String(input.kata_kunci ?? ""), bobot);
}

function normalize(
  input: Record<string, unknown>,
  allowLegacyDay5 = false
): Normalized {
  const day = String(input.day ?? "").trim() || "Day 1";

  if (!isQuestionDay(day) && !(allowLegacyDay5 && day === "Day 5")) {
    return { error: "invalid-day" };
  }

  const rawExamType = String(input.jenis_tes ?? "posttest").trim();

  if (rawExamType !== "pretest" && rawExamType !== "posttest") {
    return { error: "invalid-tes" };
  }

  const jenisTes: ExamType = rawExamType;
  const noSoal = Math.trunc(Number(input.no_soal));
  const pertanyaan = String(input.pertanyaan ?? "").trim();
  const bobot = Math.trunc(Number(input.bobot));
  const waktuSoal = Math.trunc(Number(input.waktu_soal ?? 0));

  const jenis: QuestionType =
    input.jenis_soal === "pilihan_ganda"
      ? "pilihan_ganda"
      : input.jenis_soal === "upload"
        ? "upload"
        : input.jenis_soal === "tabel"
          ? "tabel"
          : "esai";

  const choices = CHOICE_FIELDS.map((field) =>
    String(input[field] ?? "").trim()
  );

  const answerKey = String(input.jawaban_benar ?? "")
    .trim()
    .toUpperCase();

  const keywordList =
    (jenis === "esai" || jenis === "tabel") &&
    Number.isFinite(bobot) &&
    bobot > 0
      ? normalizeKeywords(input, bobot)
      : [];

  const tableConfig =
    jenis === "tabel" ? normalizeTableConfig(input.tabel_config) : null;

  if (
    !pertanyaan ||
    !Number.isInteger(noSoal) ||
    noSoal <= 0 ||
    !Number.isInteger(bobot) ||
    bobot <= 0
  ) {
    return { error: "invalid" };
  }

  if (
    !Number.isInteger(waktuSoal) ||
    waktuSoal < 0 ||
    waktuSoal > 86400
  ) {
    return { error: "invalid" };
  }

  if (
    jenis === "pilihan_ganda" &&
    choices.some((choice) => !choice)
  ) {
    return { error: "pg-lengkap" };
  }

  if (
    jenis === "pilihan_ganda" &&
    !["A", "B", "C", "D"].includes(answerKey)
  ) {
    return { error: "pg-kunci" };
  }

  if (jenis === "tabel" && !tableConfig) {
    return { error: "tabel-kosong" };
  }

  const keywordTotal = keywordList.reduce(
    (sum, item) => sum + item.bobot,
    0
  );

  if (
    (jenis === "esai" || jenis === "tabel") &&
    keywordTotal > bobot + 0.001
  ) {
    return { error: "keyword-bobot" };
  }

  const keywords = keywordList
    .map((item) => item.kata_kunci)
    .join(", ");

  return {
    error: "",
    day,
    jenisTes,
    noSoal,
    pertanyaan,
    keywords,
    keywordList,
    bobot,
    waktuSoal,
    jenis,
    choices,
    answerKey,
    tableConfig,
  };
}

function inputFromForm(form: FormData): Record<string, unknown> {
  const input: Record<string, unknown> = {};

  for (const field of [
    "day",
    "jenis_tes",
    "no_soal",
    "pertanyaan",
    "kata_kunci",
    "bobot",
    "waktu_soal",
    "jenis_soal",
    "jawaban_benar",
    "tabel_config",
    ...CHOICE_FIELDS,
  ]) {
    input[field] = form.get(field);
  }

  const names = form
    .getAll("kata_kunci[]")
    .map((value) => String(value).trim());

  const weights = form
    .getAll("bobot_kata_kunci[]")
    .map((value) => Number(String(value).replace(",", ".")));

  const pairs = names
    .map((name, index) => ({
      kata_kunci: name,
      bobot:
        Number.isFinite(weights[index]) && weights[index] > 0
          ? weights[index]
          : 1,
    }))
    .filter((item) => item.kata_kunci);

  if (pairs.length) input.keyword_list = pairs;

  return input;
}

function params(
  question: Extract<Normalized, { error: "" }>,
  gambar: string | null
) {
  return [
    question.day,
    question.jenisTes,
    question.noSoal,
    question.pertanyaan,
    question.jenis === "esai" || question.jenis === "tabel"
      ? question.keywords
      : "",
    question.bobot,
    question.waktuSoal,
    question.jenis,
    ...(question.jenis === "pilihan_ganda"
      ? question.choices
      : [null, null, null, null]),
    question.jenis === "pilihan_ganda"
      ? question.answerKey
      : null,
    question.jenis === "tabel" && question.tableConfig
      ? JSON.stringify(question.tableConfig)
      : null,
    gambar,
  ];
}

async function replaceKeywords(
  exec: Pool | PoolConnection,
  questionId: number,
  keywords: KeywordWeight[]
) {
  await exec.execute(
    "DELETE FROM soal_kata_kunci WHERE id_soal=?",
    [questionId]
  );

  for (const keyword of keywords) {
    await exec.execute(
      "INSERT INTO soal_kata_kunci (id_soal,kata_kunci,bobot) VALUES (?,?,?)",
      [questionId, keyword.kata_kunci, keyword.bobot]
    );
  }
}

/**
 * Upload seluruh file dari input name="gambar".
 * Input dapat berisi satu atau banyak gambar.
 */
async function readImages(form: FormData): Promise<ImageResult> {
  const files = form
    .getAll("gambar")
    .filter(
      (value): value is File =>
        value instanceof File && value.size > 0
    );

  const stored: string[] = [];

  try {
    for (const file of files) {
      const path = await storeQuestionImage(file);
      stored.push(path);
    }

    return stored;
  } catch (error) {
    await Promise.all(
      stored.map((path) => removeQuestionImage(path))
    );

    return error instanceof QuestionImageException
      ? error.code
      : "gambar-gagal";
  }
}

function isImageError(value: ImageResult): value is ImageError {
  return typeof value === "string";
}

/**
 * Membersihkan gambar yang tidak lagi dipakai.
 */
async function removeUnusedImages(
  oldImages: string[],
  newImages: string[]
) {
  const keep = new Set(newImages);
  const unused = oldImages.filter((path) => !keep.has(path));

  await Promise.all(
    unused.map((path) => removeQuestionImage(path))
  );
}

async function replaceQuestionImages(
  form: FormData,
  oldImages: string[]
): Promise<ImageResult> {
  const uploaded = await readImages(form);

  if (isImageError(uploaded)) return uploaded;

  /*
   * Format:
   * - hapus_gambar_list: path gambar yang ingin dihapus satu per satu.
   * - hapus_gambar=1: kompatibilitas tombol hapus semua gambar lama.
   *
   * Jika tidak ada instruksi hapus, seluruh gambar lama dipertahankan.
   */
  const removeAll = String(form.get("hapus_gambar") ?? "") === "1";

  const removeSelected = new Set(
    form
      .getAll("hapus_gambar_list")
      .map((value) => String(value))
  );

  const retained = removeAll
    ? []
    : oldImages.filter((path) => !removeSelected.has(path));

  const combined = [...retained, ...uploaded];

  return [...new Set(combined)];
}

const bulkErrors: Record<string, string> = {
  invalid:
    "lengkapi pertanyaan, nomor soal, bobot, dan waktu soal (0–86400 detik).",
  "invalid-day":
    "soal pretest/posttest hanya tersedia untuk Day 1 sampai Day 4. Day 5 menggunakan penilaian praktik.",
  "invalid-tes": "pilih jenis tes pretest atau posttest.",
  "pg-lengkap": "pilihan A sampai D wajib diisi.",
  "pg-kunci": "kunci jawaban wajib A, B, C, atau D.",
  "keyword-bobot":
    "total bobot kata kunci tidak boleh melebihi bobot soal.",
  "tabel-kosong": "soal tabel wajib memiliki minimal satu kolom.",
};

/**
 * TAMBAH SOAL
 */
export async function addSoalAction(form: FormData) {
  const session = await requireRole([
    "superadmin",
    "admin",
    "hr_staff",
  ]);

  const question = normalize(inputFromForm(form));

  if (question.error) {
    redirect(`/kelola-soal?msg=${question.error}`);
  }

  const gambarList = await readImages(form);

  if (isImageError(gambarList)) {
    redirect(`/kelola-soal?msg=${gambarList}`);
  }

  const gambar = gambarList[0] ?? null;
  const column = await questionColumn();

  try {
    const [result] = await db.execute(
      `INSERT INTO soal (
        day,jenis_tes,no_soal,\`${column}\`,kata_kunci,bobot,
        waktu_soal,jenis_soal,pilihan_a,pilihan_b,pilihan_c,
        pilihan_d,jawaban_benar,tabel_config,gambar,gambar_list
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        ...params(question, gambar),
        JSON.stringify(gambarList),
      ]
    );

    const insertedId = Number(
      (result as { insertId?: number }).insertId ?? 0
    );

    if (insertedId > 0 && question.keywordList.length) {
      await replaceKeywords(
        db,
        insertedId,
        question.keywordList
      );
    }

    await logAdminActivity({
      action: "question_create",
      session,
      entity: "soal",
      entityId:
        (result as { insertId?: number }).insertId ?? null,
      detail: `${question.jenisTes} · ${question.day} nomor ${question.noSoal}: ${question.pertanyaan}`,
    });
  } catch (error) {
    await Promise.all(
      gambarList.map((path) => removeQuestionImage(path))
    );
    throw error;
  }

  revalidatePath("/kelola-soal");
  redirect("/kelola-soal?msg=added");
}

/**
 * EDIT SOAL
 */
export async function updateSoalAction(form: FormData) {
  const session = await requireRole([
    "superadmin",
    "admin",
    "hr_staff",
  ]);

  const id = Number(form.get("id"));

  if (!Number.isInteger(id) || id <= 0) {
    redirect("/kelola-soal?msg=invalid");
  }

  const [existingRows] = await db.execute(
    "SELECT gambar,gambar_list,day FROM soal WHERE id=? LIMIT 1",
    [id]
  );

  const existing = (
    existingRows as ExistingQuestion[]
  )[0];

  if (!existing) {
    redirect("/kelola-soal?msg=invalid");
  }

  const question = normalize(
    inputFromForm(form),
    existing.day === "Day 5"
  );

  if (question.error) {
    redirect(`/kelola-soal?msg=${question.error}`);
  }

  const oldImages = parseImageList(
    existing.gambar,
    existing.gambar_list
  );

  const newImages = await replaceQuestionImages(
    form,
    oldImages
  );

  if (isImageError(newImages)) {
    redirect(`/kelola-soal?msg=${newImages}`);
  }

  const gambar = newImages[0] ?? null;
  const column = await questionColumn();

  try {
    await db.execute(
      `UPDATE soal SET
        day=?,jenis_tes=?,no_soal=?,\`${column}\`=?,
        kata_kunci=?,bobot=?,waktu_soal=?,jenis_soal=?,
        pilihan_a=?,pilihan_b=?,pilihan_c=?,pilihan_d=?,
        jawaban_benar=?,tabel_config=?,gambar=?,gambar_list=?
      WHERE id=?`,
      [
        ...params(question, gambar),
        JSON.stringify(newImages),
        id,
      ]
    );

    await replaceKeywords(
      db,
      id,
      question.keywordList
    );
  } catch (error) {
    /*
     * Jika penyimpanan database gagal, hapus file baru
     * agar tidak meninggalkan file upload yang tidak terpakai.
     */
    const newlyUploaded = newImages.filter(
      (path) => !oldImages.includes(path)
    );

    await Promise.all(
      newlyUploaded.map((path) => removeQuestionImage(path))
    );

    throw error;
  }

  /*
   * Hapus file lama setelah database berhasil diperbarui.
   */
  await removeUnusedImages(oldImages, newImages);

  await logAdminActivity({
    action: "question_update",
    session,
    entity: "soal",
    entityId: id,
    detail: `${question.jenisTes} · ${question.day} nomor ${question.noSoal}: ${question.pertanyaan}`,
  });

  revalidatePath("/kelola-soal");
  redirect("/kelola-soal?msg=updated");
}

/**
 * TAMBAH BANYAK SOAL
 */
export async function addManySoalAction(
  _previous: BulkState,
  form: FormData
): Promise<BulkState> {
  const session = await requireRole([
    "superadmin",
    "admin",
    "hr_staff",
  ]);

  let raw: unknown;

  try {
    raw = JSON.parse(String(form.get("payload") ?? "[]"));
  } catch {
    return {
      ok: false,
      message: "Format data soal tidak valid.",
    };
  }

  if (!Array.isArray(raw) || !raw.length) {
    return {
      ok: false,
      message: "Isi minimal satu soal.",
    };
  }

  if (raw.length > 100) {
    return {
      ok: false,
      message: "Maksimal 100 soal dalam sekali simpan.",
    };
  }

  const questions: Array<
    Extract<Normalized, { error: "" }>
  > = [];

  for (let index = 0; index < raw.length; index += 1) {
    const parsed = normalize(
      (raw[index] ?? {}) as Record<string, unknown>
    );

    if (parsed.error) {
      return {
        ok: false,
        message: `Soal ${index + 1}: ${bulkErrors[parsed.error]}`,
      };
    }

    questions.push(parsed);
  }

  const column = await questionColumn();
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    for (const question of questions) {
      const [inserted] = await connection.execute(
        `INSERT INTO soal (
          day,jenis_tes,no_soal,\`${column}\`,kata_kunci,bobot,
          waktu_soal,jenis_soal,pilihan_a,pilihan_b,pilihan_c,
          pilihan_d,jawaban_benar,tabel_config,gambar,gambar_list
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          ...params(question, null),
          JSON.stringify([]),
        ]
      );

      const keywordQuestionId = Number(
        (inserted as { insertId?: number }).insertId ?? 0
      );

      if (
        keywordQuestionId > 0 &&
        question.keywordList.length
      ) {
        await replaceKeywords(
          connection,
          keywordQuestionId,
          question.keywordList
        );
      }
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();

    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Gagal menyimpan soal.",
    };
  } finally {
    connection.release();
  }

  revalidatePath("/kelola-soal");

  await logAdminActivity({
    action: "question_bulk",
    session,
    entity: "soal",
    detail: `${questions.length} soal ${[
      ...new Set(questions.map((question) => question.jenisTes)),
    ].join("/")} ditambahkan untuk ${[
      ...new Set(questions.map((question) => question.day)),
    ].join(", ")}.`,
  });

  redirect(
    `/kelola-soal?msg=banyak&count=${questions.length}`
  );
}

export async function importManySoalAction(
  _previous: BulkState,
  form: FormData
): Promise<BulkState> {
  const session = await requireRole(["superadmin", "admin", "hr_staff"]);
  const file = form.get("file");

  if (!(file instanceof File)) {
    return { ok: false, message: "Pilih file soal terlebih dahulu." };
  }
  if (file.size > 5 * 1024 * 1024) {
    return { ok: false, message: "Ukuran file maksimal 5 MB." };
  }

  const name = file.name.toLowerCase();
  let records: Record<string, unknown>[] = [];

  try {
    if (name.endsWith(".xlsx")) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const sheet = workbook.worksheets[0];
      if (!sheet) return { ok: false, message: "File Excel tidak memiliki worksheet." };

      const headers = (sheet.getRow(1).values as unknown[])
        .slice(1)
        .map((value) => String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"));

      records = sheet.getSheetValues().slice(2).map((values) => {
        const record: Record<string, unknown> = {};
        (values as unknown[]).slice(1).forEach((value, index) => {
          const key = headers[index];
          if (key) record[key] = value;
        });
        return record;
      }).filter((record) => Object.values(record).some((value) => String(value ?? "").trim()));
    } else if (name.endsWith(".csv")) {
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const lines = text.split(/\r?\n/).filter((line) => line.trim());
      const parseCsvLine = (line: string) => {
        const values: string[] = [];
        let value = "";
        let quoted = false;
        for (let index = 0; index < line.length; index += 1) {
          const char = line[index];
          if (char === '"') {
            if (quoted && line[index + 1] === '"') {
              value += '"';
              index += 1;
            } else quoted = !quoted;
          } else if (char === "," && !quoted) {
            values.push(value);
            value = "";
          } else value += char;
        }
        values.push(value);
        return values;
      };
      if (!lines.length) return { ok: false, message: "File CSV kosong." };
      const headers = parseCsvLine(lines[0]).map((value) =>
        value.trim().toLowerCase().replace(/[\s-]+/g, "_")
      );
      records = lines.slice(1).map((line) => {
        const values = parseCsvLine(line);
        const record: Record<string, unknown> = {};
        headers.forEach((header, index) => {
          if (header) record[header] = values[index] ?? "";
        });
        return record;
      }).filter((record) => Object.values(record).some((value) => String(value ?? "").trim()));
    } else {
      return { ok: false, message: "Format file harus .xlsx atau .csv." };
    }
  } catch {
    return { ok: false, message: "File tidak dapat dibaca. Periksa format dan header kolom." };
  }

  if (!records.length) return { ok: false, message: "Tidak ada soal yang ditemukan pada file." };
  if (records.length > 100) return { ok: false, message: "Maksimal 100 soal dalam satu file." };

  const questions: Array<Extract<Normalized, { error: "" }>> = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    const jenisSoal = String(record.jenis_soal ?? "esai").trim().toLowerCase();
    const normalizedJenis = jenisSoal === "pilihan_ganda" || jenisSoal === "tabel" || jenisSoal === "upload"
      ? jenisSoal
      : "esai";
    const parsed = normalize({
      ...record,
      jenis_soal: normalizedJenis,
      jenis_tes: String(record.jenis_tes ?? "posttest").trim().toLowerCase(),
      waktu_soal: record.waktu_soal ?? 0,
      tabel_config: normalizedJenis === "tabel" ? JSON.stringify(SIMPLE_TABLE_PRESET) : record.tabel_config,
    });
    if (parsed.error) {
      return { ok: false, message: `Baris ${index + 2}: ${bulkErrors[parsed.error]}` };
    }
    questions.push(parsed);
  }

  const column = await questionColumn();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    for (const question of questions) {
      const [inserted] = await connection.execute(
        `INSERT INTO soal (
          day,jenis_tes,no_soal,\`${column}\`,kata_kunci,bobot,
          waktu_soal,jenis_soal,pilihan_a,pilihan_b,pilihan_c,
          pilihan_d,jawaban_benar,tabel_config,gambar,gambar_list
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [...params(question, null), JSON.stringify([])]
      );
      const insertedId = Number((inserted as { insertId?: number }).insertId ?? 0);
      if (insertedId > 0 && question.keywordList.length) {
        await replaceKeywords(connection, insertedId, question.keywordList);
      }
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    return { ok: false, message: error instanceof Error ? error.message : "Gagal mengimport soal." };
  } finally {
    connection.release();
  }

  revalidatePath("/kelola-soal");
  await logAdminActivity({
    action: "question_bulk",
    session,
    entity: "soal",
    detail: `${questions.length} soal diimport melalui file untuk ${[
      ...new Set(questions.map((question) => question.day)),
    ].join(", ")}.`,
  });
  redirect(`/kelola-soal?msg=banyak&count=${questions.length}`);
}

/**
 * HAPUS SOAL BESERTA SELURUH GAMBAR
 */
export async function deleteSoalAction(form: FormData) {
  const session = await requireRole([
    "superadmin",
    "admin",
    "hr_staff",
  ]);

  const id = Number(form.get("id"));

  if (!Number.isInteger(id) || id <= 0) return;

  const [rows] = await db.execute(
    "SELECT day,no_soal,pertanyaan,gambar,gambar_list FROM soal WHERE id=? LIMIT 1",
    [id]
  );

  const question = (
    rows as Array<{
      day: string;
      no_soal: number;
      pertanyaan: string;
      gambar: string | null;
      gambar_list: string | null;
    }>
  )[0];

  if (!question) return;

  const images = parseImageList(
    question.gambar,
    question.gambar_list
  );

  await db.execute(
    "DELETE FROM soal_kata_kunci WHERE id_soal=?",
    [id]
  );

  await db.execute(
    "DELETE FROM soal WHERE id=?",
    [id]
  );

  await Promise.all(
    images.map((path) => removeQuestionImage(path))
  );

  await logAdminActivity({
    action: "question_delete",
    session,
    entity: "soal",
    entityId: id,
    detail: `${question.day} nomor ${question.no_soal}: ${question.pertanyaan}`,
  });

  revalidatePath("/kelola-soal");
}
