import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/session";
import { loginAction } from "./actions";
import { btnPrimary, inputClass } from "@/components/ui";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getAdminSession()) redirect("/admin");
  const { error } = await searchParams;
  const message = error === "required" ? "Mohon lengkapi username dan kode akses." : error === "inactive" ? "Akun ini sedang dinonaktifkan. Hubungi Super Admin." : error ? "Username atau kode akses salah." : "";
  return (
    <main className="grid min-h-[100svh] grid-cols-1 bg-[#f6f6ff] lg:grid-cols-[minmax(390px,44%)_1fr]">
      <section className="relative z-10 flex min-h-[100svh] items-center justify-center px-5 py-8 sm:px-10 lg:min-h-screen lg:px-[12%]">
        <div className="w-full max-w-[440px] rounded-[24px] border border-rei-900/8 bg-white/95 p-6 shadow-[0_20px_60px_rgba(15,5,44,0.10)] sm:p-9 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
          <img src="/logo-rei-2.png" alt="Raja Emas Indonesia" className="mb-8 h-10 w-auto object-contain sm:h-12" />
          <header className="mb-7">
            <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-[#966e0e] sm:text-[11px]">Dashboard Admin CBT</p>
            <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-rei-900 sm:text-4xl">Selamat datang kembali</h1>
            <p className="mt-2 text-sm text-rei-900/55">Masukkan username dan kode akses Anda.</p>
          </header>
          <form action={loginAction} className="grid gap-4 sm:gap-5">
            {message && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{message}</p>}
            <label className="grid gap-2 text-sm font-bold text-rei-900">Username
              <input className={`${inputClass} h-12 sm:h-13`} name="username" autoComplete="username" required autoFocus />
            </label>
            <label className="grid gap-2 text-sm font-bold text-rei-900">Kode Akses / Token
              <input className={`${inputClass} h-12 sm:h-13`} type="password" name="password" autoComplete="current-password" required />
            </label>
            <button type="submit" className={`${btnPrimary} mt-1 h-12 w-full text-base sm:h-13`}>Masuk</button>
          </form>
          <p className="mt-7 text-center text-xs text-rei-900/40">© {new Date().getFullYear()} Raja Emas Indonesia</p>
        </div>
      </section>
      <section className="absolute inset-y-0 right-0 hidden w-[56%] overflow-hidden bg-rei-900 lg:block">
        <img src="/raja-emas-store.png" alt="Toko Raja Emas Indonesia" className="h-full w-full object-cover object-center" />
        <div className="absolute inset-0 bg-gradient-to-r from-rei-950/30 via-transparent to-rei-950/10" />
      </section>
    </main>
  );
}
