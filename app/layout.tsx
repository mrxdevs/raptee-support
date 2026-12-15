import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Raptee.HV | Support workspace",
  description: "Rider conversations and support cases",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
