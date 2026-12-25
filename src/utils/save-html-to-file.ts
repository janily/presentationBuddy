import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";

export type SaveHtmlToFileOptions = {
  prefix?: string;
};

export type GeneratedSlidesDir = {
  dir: string;
  source: "custom" | "vercel" | "local";
};

function getProjectRoot() {
  let projectRoot = process.cwd();

  // When running `mastra dev`, process.cwd() points to .mastra/output.
  if (projectRoot.includes(".mastra")) {
    const mastraIndex = projectRoot.indexOf(".mastra");
    projectRoot = projectRoot.substring(0, mastraIndex).replace(/[\\/]$/, "");
  }

  return projectRoot;
}

export function resolveGeneratedSlidesDir(): GeneratedSlidesDir {
  if (process.env.GENERATED_SLIDES_DIR) {
    return {
      dir: process.env.GENERATED_SLIDES_DIR,
      source: "custom",
    };
  }

  if (process.env.VERCEL === "1") {
    return {
      dir: path.join("/tmp", "generated-slides"),
      source: "vercel",
    };
  }

  return {
    // New runtime files must go through the API even in production Next builds.
    dir: path.join(getProjectRoot(), "generated-slides"),
    source: "local",
  };
}

export function isDeckFilename(filename: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,249}\.html$/.test(filename) && !filename.includes("..");
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Saves HTML to the configured generated-slides folder and returns the preview URL.
 *
 * @param html - The HTML content to write to disk.
 * @param options - Optional filename customizations.
 * @returns The URL where the generated HTML can be accessed.
 */
export async function saveHtmlToFile(
  html: string,
  options?: SaveHtmlToFileOptions,
): Promise<string> {
  const prefix = options?.prefix ?? "presentation";
  const fileName = `${prefix}-${randomUUID()}.html`;
  if (!isDeckFilename(fileName)) throw new Error("Invalid presentation filename prefix");
  const output = resolveGeneratedSlidesDir();
  const filePath = path.join(output.dir, fileName);

  await mkdir(output.dir, { recursive: true, mode: 0o700 });

  let lastError: unknown;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await writeFile(filePath, html, { mode: 0o600, encoding: "utf8" });
      // Possession of this URL grants access to the document. Keep it out of logs.
      return `/api/preview/${fileName}`;
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await wait(1_000);
      }
    }
  }

  throw lastError;
}
