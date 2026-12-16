import { superAdminRequest } from "./superAdminRequest";

export interface SuperAdminIgenCutRelease {
  platform: "win32";
  arch: "x64";
  version: string;
  releaseNotes: string;
  releaseDate: string;
  fileName: string;
  size: number;
  hasBlockmap: boolean;
}

export interface IgenCutReleaseUpload {
  version: string;
  releaseNotes: string;
  installer: File;
  blockmap?: File | null;
}

const root = "/api/v1/super-admin/igencut-updates";

export const superAdminIgenCutReleaseService = {
  async list(): Promise<SuperAdminIgenCutRelease[]> {
    const result = await superAdminRequest(`${root}/releases`, { suppressErrorToast: true }) as { releases: SuperAdminIgenCutRelease[] };
    return result.releases || [];
  },

  async upload(input: IgenCutReleaseUpload): Promise<SuperAdminIgenCutRelease> {
    const body = new FormData();
    body.set("version", input.version);
    body.set("releaseNotes", input.releaseNotes);
    body.set("file", input.installer);
    if (input.blockmap) body.set("blockmap", input.blockmap);
    const result = await superAdminRequest(`${root}/releases`, {
      method: "POST",
      body,
      suppressSuccessToast: true,
      suppressErrorToast: true,
    }) as { release: SuperAdminIgenCutRelease };
    return result.release;
  },
};
