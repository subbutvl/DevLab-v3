import { z } from "zod";
import { relDirname, relJoin } from "../../paths";
import type { StackInfo } from "../../types";
import type { DetectContext, StackProvider } from "../types";
import { parseCargoToml } from "./cargoToml";

const CONFIG = "src-tauri/tauri.conf.json";

const configSchema = z.object({
  productName: z.string().optional().catch(undefined),
  version: z.string().optional().catch(undefined),
});

function parseConfig(text: string | null): z.infer<typeof configSchema> {
  if (text === null) return {};
  try {
    const parsed = configSchema.safeParse(JSON.parse(text.replace(/^\uFEFF/, "")));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

async function detectOne(ctx: DetectContext, configPath: string): Promise<StackInfo> {
  const root = relDirname(configPath); // "src-tauri" or "app/src-tauri"
  const config = parseConfig(await ctx.readText(configPath));
  const cargoText = await ctx.readText(relJoin(root, "Cargo.toml"));
  const cargo = cargoText === null ? null : parseCargoToml(cargoText);
  const tauriDependency = cargo?.dependencies.find((dep) => dep.name === "tauri" && !dep.dev);

  return {
    stack: "tauri",
    root,
    framework: "Tauri",
    language: "Rust",
    packageManager: "cargo",
    manifestName: config.productName ?? cargo?.name ?? null,
    manifestDescription: cargo?.description ?? null,
    version: tauriDependency?.version || null,
    targetFramework: null,
    runtimeVersion: null,
    monorepo: false,
    scripts: {},
    dependencies: cargo?.dependencies ?? [],
  };
}

async function detect(ctx: DetectContext): Promise<StackInfo[] | null> {
  const configs = ctx.markersFound.filter(
    (marker) => marker === CONFIG || marker.endsWith(`/${CONFIG}`),
  );
  if (configs.length === 0) return null;
  return Promise.all(configs.sort().map((config) => detectOne(ctx, config)));
}

/** Claims the Rust part of a Tauri app; the node provider reports its frontend. */
export const tauriProvider: StackProvider = {
  id: "tauri",
  displayName: "Tauri",
  priority: 30,
  markers: [CONFIG],
  artifactDirs: ["target"],
  iconFor: () => "tauri",
  detect,
  runtimes: () => [],
  dependencyCheck: () => ({ unsupported: "Cargo packages can't be checked yet." }),
  runCommands: () => ({ unsupported: "Cargo projects can't run builds yet." }),
};
