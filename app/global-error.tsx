"use client";

import { ErrorFallback } from "@/components/ErrorFallback";
import { BRAND } from "@/lib/brand";
import { SITE } from "@/lib/site";

/** Everything failed, the layout too, so this brings its own document. */
export default function GlobalError({ error }: { error: Error }) {
  return (
    <html lang={SITE.locale}>
      <head>
        <title>{SITE.name}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body style={{ margin: 0, background: BRAND.colors.cream }}>
        <ErrorFallback error={error} />
      </body>
    </html>
  );
}
