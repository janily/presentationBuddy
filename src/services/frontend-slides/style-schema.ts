import z from "zod";

export const frontendSlidesPurposeSchema = z.enum(["pitch-deck", "teaching-tutorial", "conference-talk", "internal-presentation"]);
export const frontendSlidesDensitySchema = z.enum(["speaker-led", "reading-first"]);

// These values are inserted into the generated document's style element. Use
// literal color values and font names only, never CSS declarations or markup.
const color = z.string().trim().max(128).regex(
  /^(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|[a-z]+|(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch))\([a-z\d.,%+\- /]+\))$/i,
  "Expected a CSS color literal",
);
const fontName = z.string().trim().min(1).max(128).regex(/^[^<>{};"\\\r\n]+$/, "Expected a font name");

export const frontendSlidesStyleSpecSchema = z.object({
  id: z.string().max(128).regex(/^[a-z0-9_-]+$/i),
  name: z.string(),
  source: z.enum(["frontend-slides-preset", "frontend-slides-custom", "frontend-slides-bold-template"]),
  vibe: z.string(),
  layout: z.string(),
  typography: z.object({ display: fontName, body: fontName }),
  palette: z.object({
    background: color,
    surface: color,
    text: color,
    accent: color,
    secondary: color,
  }),
  signatureElements: z.array(z.string()),
  boldTemplate: z.object({
    slug: z.string(),
    tagline: z.string(),
    mood: z.array(z.string()),
    tone: z.array(z.string()),
    formality: z.string(),
    density: z.string(),
    scheme: z.string(),
    bestFor: z.string(),
    avoidFor: z.string(),
    previewMd: z.string(),
    designMd: z.string(),
  }).optional(),
});

export const frontendSlidesStylePreviewSchema = z.object({
  style: frontendSlidesStyleSpecSchema,
  previewImage: z.string(),
});

export type FrontendSlidesPurpose = z.infer<typeof frontendSlidesPurposeSchema>;
export type FrontendSlidesDensity = z.infer<typeof frontendSlidesDensitySchema>;
export type FrontendSlidesStyleSpec = z.infer<typeof frontendSlidesStyleSpecSchema>;
export type FrontendSlidesStylePreview = z.infer<typeof frontendSlidesStylePreviewSchema>;
