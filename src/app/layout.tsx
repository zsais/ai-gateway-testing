import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ContractGuard — Enterprise Contract-Matching & Approval Workbench',
  description:
    'Vercel App, Edge & Durable Workflow layer augmenting a Google Cloud Platform (Cloud Run) Master Pricing Catalog and Compliance Audit system of record.',
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

const themeInitScript = `
(function() {
  try {
    var stored = localStorage.getItem('contractguard-theme');
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var isDark = stored ? stored === 'dark' : prefersDark;
    document.documentElement.classList.toggle('dark', isDark);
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
        {/* Load Geist Sans & Geist Mono from Google Fonts with clean system fallback so offline builds never block */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500;600&family=Geist:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="min-h-screen bg-[var(--geist-background)] text-[var(--geist-foreground)] font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
