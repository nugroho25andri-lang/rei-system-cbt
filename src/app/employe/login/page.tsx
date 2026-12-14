import { redirect } from "next/navigation";
import { getEmployeeSession } from "@/lib/employee-session";
import { employeeLoginAction } from "../actions";

const errors: Record<string, string> = { invalid: "Email atau password salah.", inactive: "Akun peserta sedang tidak aktif.", "already-set": "Password akun ini sudah dibuat. Silakan login." };
export default async function EmployeeLoginPage({ searchParams }: { searchParams: Promise<{ error?: string; verified?: string }> }) {
  if (await getEmployeeSession()) redirect("/employe/dashboard");
  const { error, verified } = await searchParams;
  return (
    <main className="grid min-h-[100svh] grid-cols-1 bg-[#f6f6ff] lg:grid-cols-[minmax(390px,44%)_1fr]">
      <section className="relative z-10 flex min-h-[100svh] items-center justify-center px-5 py-8 sm:px-10 lg:min-h-screen lg:px-[12%]">
        <div className="w-full max-w-[440px] rounded-[24px] border border-rei-900/8 bg-white/95 p-6 shadow-[0_20px_60px_rgba(15,5,44,0.10)] sm:p-9 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
          <img src="/logo-rei-2.png" alt="Raja Emas Indonesia" className="mb-8 h-10 w-auto object-contain sm:h-12" />
          <header className="mb-7">
            <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-[#966e0e] sm:text-[11px]">Login Peserta CBT</p>
            <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-rei-900 sm:text-4xl">Selamat datang kembali</h1>
            <p className="mt-2 text-sm text-rei-900/55">Masukkan email dan password Anda.</p>
          </header>
          <form action={employeeLoginAction} className="grid gap-4 sm:gap-5">
            {verified && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">Email dan NIP terverifikasi. Masukkan password.</p>}
            {error && <p className="error" role="alert">{errors[error] ?? "Terjadi kesalahan."}</p>}
            <label className="grid gap-2 text-sm font-bold text-rei-900">Email
              <input className="h-12 w-full rounded-lg border border-rei-900/15 bg-white px-3.5 text-sm text-rei-900 outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/30 sm:h-13" name="email" type="email" required autoComplete="email" />
            </label>
            <label className="grid gap-2 text-sm font-bold text-rei-900">Password
              <input className="h-12 w-full rounded-lg border border-rei-900/15 bg-white px-3.5 text-sm text-rei-900 outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-400/30 sm:h-13" name="password" type="password" required autoComplete="current-password" />
            </label>
            <button type="submit" className="h-12 w-full rounded-lg bg-gold-500 text-base font-bold text-rei-900 transition hover:bg-gold-400 sm:h-13">Masuk ke CBT</button>
          </form>
          <a className="mt-6 block text-center text-sm font-bold text-rei-700 hover:text-rei-900" href="/employe">Kembali ke verifikasi email &amp; NIP</a>
        </div>
      </section>
      <section className="absolute inset-y-0 right-0 hidden w-[56%] overflow-hidden bg-rei-900 lg:block">
        <img src="/raja-emas-store.png" alt="Toko Raja Emas Indonesia" className="h-full w-full object-cover object-center" />
        <div className="absolute inset-0 bg-gradient-to-r from-rei-950/30 via-transparent to-rei-950/10" />
      </section>
    </main>
  );
}
