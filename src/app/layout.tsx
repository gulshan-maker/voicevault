import type { Metadata } from "next";
import { ThemeProvider } from "@/components/ThemeProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "VoiceVault — Personal Instagram & Snapchat Voice Note Archive",
  description:
    "Import your official Instagram and Snapchat data exports and turn years of voice messages into a searchable, local-first personal archive.",
};

const themeInitScript = `
(function() {
  try {
    var pref = localStorage.getItem('voicevault:theme') || 'system';
    var isDark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen bg-[var(--vv-bg)] text-[var(--vv-text)] font-sans selection:bg-teal-500/20 selection:text-teal-700 dark:selection:text-teal-300">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
