import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/bodoni-moda/latin-500.css";
import "@fontsource/bodoni-moda/latin-500-italic.css";
import "@fontsource-variable/space-grotesk";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "./globals.css";
import { Workspace } from "./components/Workspace";

export const metadata: Metadata = {
  title: "FactLock",
  description: "Check the assumptions behind your plan and see what needs attention.",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('factlock.theme')==='light')document.documentElement.dataset.theme='light'}catch{}",
          }}
        />
        <Workspace>{children}</Workspace>
      </body>
    </html>
  );
}
