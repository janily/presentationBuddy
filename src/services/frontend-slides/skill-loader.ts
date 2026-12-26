import { readFile } from "node:fs/promises";
import path from "node:path";
import type { FrontendSlidesStyleSpec } from "./style-schema";

export type FrontendSlidesFinalContext = {
  skill: string;
  htmlTemplate: string;
  viewportBaseCss: string;
  animationPatterns: string;
  stylePresets?: string;
  boldTemplateDesign?: {
    name: string;
    slug: string;
    path: string;
    content: string;
  };
};

export type FrontendSlidesDiscoveryContext = {
  skill: string;
  stylePresets: string;
};

function getProjectRoot() {
  let projectRoot = process.cwd();

  if (projectRoot.includes(".mastra")) {
    const mastraIndex = projectRoot.indexOf(".mastra");
    projectRoot = projectRoot.substring(0, mastraIndex).replace(/[\\/]$/, "");
  }

  return projectRoot;
}

export function resolveFrontendSlidesSkillDir() {
  return path.join(getProjectRoot(), ".claude", "skills", "frontend-slides");
}

// Skill assets are immutable per deployment. Cache the promise so concurrent
// generations share the initial read. Never retain failures or user content.
const deployedFiles = new Map<string, Promise<string>>();

async function readSkillFile(relativePath: string) {
  const skillDir = resolveFrontendSlidesSkillDir();
  const filePath = path.resolve(skillDir, relativePath);
  const relative = path.relative(skillDir, filePath);
  if (path.isAbsolute(relativePath) || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Cannot load a file outside the frontend-slides skill directory");
  }
  if (process.env.NODE_ENV !== "production") return readFile(filePath, "utf8");
  const cached = deployedFiles.get(filePath);
  if (cached) return cached;

  const pending = readFile(filePath, "utf8").catch((error) => {
    deployedFiles.delete(filePath);
    throw error;
  });
  deployedFiles.set(filePath, pending);
  return pending;
}

async function readOptionalSkillFile(relativePath: string) {
  try {
    return await readSkillFile(relativePath);
  } catch {
    return undefined;
  }
}

async function loadSelectedBoldTemplateDesign(styleSpec?: FrontendSlidesStyleSpec) {
  if (styleSpec?.source !== "frontend-slides-bold-template" || !styleSpec.boldTemplate?.designMd) {
    return undefined;
  }

  const { slug, designMd } = styleSpec.boldTemplate;
  if (!/^[a-z0-9-]+$/.test(slug) || styleSpec.id !== `bold-template-${slug}` || designMd !== `bold-template-pack/templates/${slug}/design.md`) {
    throw new Error("Cannot load a file outside the frontend-slides skill directory or selected template");
  }

  return {
    name: styleSpec.name,
    slug,
    path: designMd,
    content: await readSkillFile(designMd),
  };
}

export async function loadFrontendSlidesFinalContext(styleSpec?: FrontendSlidesStyleSpec): Promise<FrontendSlidesFinalContext> {
  const [skill, htmlTemplate, viewportBaseCss, animationPatterns, stylePresets, boldTemplateDesign] = await Promise.all([
    readSkillFile("SKILL.md"),
    readSkillFile("html-template.md"),
    readSkillFile("viewport-base.css"),
    readSkillFile("animation-patterns.md"),
    readOptionalSkillFile("STYLE_PRESETS.md"),
    loadSelectedBoldTemplateDesign(styleSpec),
  ]);

  return {
    skill,
    htmlTemplate,
    viewportBaseCss,
    animationPatterns,
    stylePresets,
    boldTemplateDesign,
  };
}

export async function loadFrontendSlidesDiscoveryContext(): Promise<FrontendSlidesDiscoveryContext> {
  const [skill, stylePresets] = await Promise.all([
    readSkillFile("SKILL.md"),
    readSkillFile("STYLE_PRESETS.md"),
  ]);

  return { skill, stylePresets };
}
