import { superAdminRequest } from "./superAdminRequest";

export type IgenCutPlatform = "win32" | "darwin";
export type IgenCutArchitecture = "x64" | "arm64";

export interface SuperAdminIgenCutRelease {
  platform: IgenCutPlatform;
  arch: IgenCutArchitecture;
  version: string;
  releaseNotes: string;
  releaseDate: string;
  fileName: string;
  size: number;
}

export interface IgenCutReleaseUpload {
  platform: IgenCutPlatform;
  arch: IgenCutArchitecture;
  version: string;
  releaseNotes: string;
  file: File;
}

const root = "/api/v1/super-admin/igencut-updates";

export const superAdminIgenCutReleaseService = {
  async list(): Promise<SuperAdminIgenCutRelease[]> {
    const result = await superAdminRequest(`${root}/releases`, { suppressErrorToast: true }) as { releases: SuperAdminIgenCutRelease[] };
    return result.releases || [];
  },

  async upload(input: IgenCutReleaseUpload): Promise<SuperAdminIgenCutRelease> {
    const body = new FormData();
    body.set("platform", input.platform);
    body.set("arch", input.arch);
    body.set("version", input.version);
    body.set("releaseNotes", input.releaseNotes);
    body.set("file", input.file);
    const result = await superAdminRequest(`${root}/releases`, {
      method: "POST",
      body,
      suppressSuccessToast: true,
      suppressErrorToast: true,
    }) as { release: SuperAdminIgenCutRelease };
    return result.release;
  },
};
