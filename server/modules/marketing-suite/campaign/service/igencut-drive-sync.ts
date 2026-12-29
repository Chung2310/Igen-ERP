import { UserModel } from "../../../../model/user.model";
import { saveGeneratedFileUrlToIgenDrive } from "../../../../service/igen-drive-generated.service";
import { RenderTask } from "./igencut-render";

let syncing = false;

export async function syncCampaignRenderFiles(save = saveGeneratedFileUrlToIgenDrive) {
  if (syncing) return;
  syncing = true;
  try {
    // Claim one file at a time across schedulers. A crash or failed copy leaves it due again.
    for (let count = 0; count < 10; count++) {
      const retryAt = new Date(Date.now() + 7 * 60_000);
      const task = await RenderTask.findOneAndUpdate(
        { status: "done", studio: { $ne: true }, driveSyncAt: { $lte: new Date() } },
        { $set: { driveSyncAt: retryAt } },
        { sort: { driveSyncAt: 1 } },
      ).select("owner company result").lean();
      if (!task) break;
      try {
        if (!task.company || !task.result) throw new Error("Thiếu doanh nghiệp hoặc video.");
        const user = await UserModel.findOne({ _id: task.owner, companyCode: task.company })
          .select("displayName email").lean();
        if (!user) throw new Error("Không tìm thấy chủ video trong doanh nghiệp.");
        await save({
          userId: task.owner, companyCode: task.company, userName: user.displayName || user.email,
          sourceKey: `igencut:${task._id}`, sourceModule: "Marketing",
          name: `Video-IgenCut-${task._id}.mp4`, mimeType: "video/mp4", fileUrl: task.result,
        });
        await RenderTask.updateOne({ _id: task._id, driveSyncAt: retryAt }, { $unset: { driveSyncAt: 1 } });
      } catch (error) {
        console.error("[iGenCut] Sẽ thử lại lưu video vào iGen Drive", task._id, error);
      }
    }
  } finally {
    syncing = false;
  }
}
