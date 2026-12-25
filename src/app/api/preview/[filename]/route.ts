import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { deckPreviewHeaders } from "@/src/utils/presentation-preview-policy.mjs";
import { isDeckFilename, resolveGeneratedSlidesDir } from "@/src/utils/save-html-to-file";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params;
  if (!isDeckFilename(filename)) {
    return Response.json({ error: "Invalid filename" }, { status: 400 });
  }

  const filePath = path.join(resolveGeneratedSlidesDir().dir, filename);
  try {
    const file = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) {
        await file.close();
        return Response.json({ error: "File not found" }, { status: 404 });
      }
      // Limit queued chunks for decks containing large embedded images. The
      // read stream closes its own file descriptor on EOF and cancellation.
      const chunks = file.createReadStream({ highWaterMark: 256 * 1024 });
      const stream = Readable.toWeb(chunks, { strategy: { highWaterMark: 1 } });
      return new Response(stream as ReadableStream<Uint8Array>, {
        headers: { ...deckPreviewHeaders, "Content-Type": "text/html; charset=utf-8" },
      });
    } catch (error) {
      await file.close();
      throw error;
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") {
      return Response.json({ error: "File not found" }, { status: 404 });
    }
    console.error("Failed to open presentation preview", { code });
    return Response.json({ error: "Preview unavailable" }, { status: 500 });
  }
}
