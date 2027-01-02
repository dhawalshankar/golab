import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import styles from "./challenges.module.css";

const heading = Space_Grotesk({ variable: "--font-heading", subsets: ["latin"] });
const body = JetBrains_Mono({ variable: "--font-body", subsets: ["latin"] });

/** The frame of every page except the playground, with the same header. */
export default function Shell({ children }: { children: ReactNode }) {
  return (
    <div className={`${styles.page} ${heading.variable} ${body.variable}`}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <Image src="/logo.svg" alt="" width={30} height={30} loading="eager" />
          <div>
            <span>GoLab</span>
            <a href="https://golangforall.in" target="_blank" rel="noreferrer">
              by GolangForAll
            </a>
          </div>
        </div>
        <Link className={styles.link} href="/">
          playground
        </Link>
      </header>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
