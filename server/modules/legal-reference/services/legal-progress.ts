import type { LegalStage } from "../../../../src/shared/legal-stage";
import type { AuthenticatedRequest } from "../../../middleware/auth";

// Record only the stage, never the question or text of the documents.
// A slow write from one stage must not overwrite a later stage.
export function stageReporter(req: AuthenticatedRequest) {
  const requestId = req.headers?.["x-legal-request-id"];
  const user = req.user;
  let queue = Promise.resolve();
  return (stage: LegalStage) => {
    if (!user?.id || typeof requestId !== "string" || !/^[\w.:-]{1,200}$/.test(requestId)) return;
    queue = queue.then(async () => {
      const { AssistantTurnModel } = await import("../../../assistant/models");
      await AssistantTurnModel.updateOne({
        companyCode:user.companyCode, userId:user.id, branchId:user.branchId || "", requestId,
        status:{$in:["processing","executing"]},
        steps:{$elemMatch:{actionId:"legal.document.answer",requestId,status:"executing"}},
      },{$set:{legalStage:stage}},{timestamps:false,maxTimeMS:1000});
    }).catch(() => undefined);
  };
}
