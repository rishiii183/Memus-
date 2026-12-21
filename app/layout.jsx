import './globals.css';

export const metadata = {
  title: 'Mamius · Workspace',
  description: 'Personal Jobs and Agency CRM powered by Next.js and Supabase.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
