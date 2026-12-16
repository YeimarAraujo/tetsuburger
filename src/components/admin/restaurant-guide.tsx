import { readFile } from "node:fs/promises";
import path from "node:path";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export async function RestaurantGuide() {
  const guide = await readFile(path.join(process.cwd(), "docs/gestion-gastronomica.md"), "utf8");
  const [intro, ...sections] = guide.trim().split(/\r?\n## /);
  return (
    <section id="guia" className="scroll-mt-24">
      <Card>
        <CardHeader>
          <CardTitle>Guía de gestión gastronómica</CardTitle>
          <p className="text-xs text-muted-foreground">{intro.trim().split(/\r?\n/).at(-1)}</p>
        </CardHeader>
        <CardContent className="divide-y">
          {sections.map(section => {
            const [title, ...body] = section.trim().split(/\r?\n\r?\n/);
            return (
              <details key={title} className="py-3">
                <summary className="cursor-pointer font-medium">{title}</summary>
                <div className="mt-3 max-w-prose space-y-3 leading-relaxed">
                  {body.map(line => line.startsWith("[") ? (
                    <div key={line} className="flex flex-wrap gap-3 text-xs">
                      {Array.from(line.matchAll(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g), ([, name, url]) => (
                        <a key={url} className="underline underline-offset-4" href={url} target="_blank" rel="noreferrer">{name}</a>
                      ))}
                    </div>
                  ) : <p key={line}>{line}</p>)}
                </div>
              </details>
            );
          })}
        </CardContent>
      </Card>
    </section>
  );
}
