import type { Metadata } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";

const nunito = Nunito({
  subsets: ["latin"],
  variable: "--font-nunito",
});

export const metadata: Metadata = {
  title: "CBT REI",
  description: "Raja Emas Indonesia Training Assessment",
  icons: { icon: "/logo-rei-2.png" },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id" className={nunito.variable}><body>{children}</body></html>;
}
