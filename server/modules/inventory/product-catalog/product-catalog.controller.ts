import { retailScopeFromRequest } from "../../retail/contracts";
import { requiresInventoryCatalog } from "./catalog-policy";
import { customerScopeFromRequest } from "../../customer-management/customer-branch-scope";
import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "../../../middleware/auth";
import { ProductCatalogService } from "./product-catalog.service";
import { ProductCatalogResourceService } from "./product-catalog-resource.service";
import { ProductPriceService } from "./product-price.service";
import { CatalogSeedService } from "./catalog-seed.service";
import { readCatalogBranchSummaries, readCatalogWorkspace, updateCatalogWorkspace } from "./catalog-workspace.service";

function companyCode(req: AuthenticatedRequest): string {
  if (!req.user?.companyCode) {
    throw Object.assign(new Error("Tài khoản chưa được gắn với công ty."), { statusCode: 400 });
  }
  return req.user.companyCode;
}

function actor(req: AuthenticatedRequest): string {
  if (!req.user?.id) {
    throw Object.assign(new Error("Người dùng chưa được xác thực."), { statusCode: 401 });
  }
  return req.user.id;
}

function query(req: AuthenticatedRequest): Record<string, unknown> {
  return req.query as Record<string, unknown>;
}

export const productCatalogController = {
  getWorkspace: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const data = await readCatalogWorkspace(companyCode(req));
      const branch = retailScopeFromRequest(req.user || {}, { companyCode: companyCode(req), branchId: req.query.branchId });
      res.json({ success: true, data: { ...data, inventoryRequired: requiresInventoryCatalog({
        companyCode: companyCode(req), branchId: branch.branchId || "",
      }) } });
    } catch (error) { next(error); }
  },
  updateWorkspace: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await updateCatalogWorkspace(companyCode(req), req.body?.mode) });
    } catch (error) { next(error); }
  },
  listPrices: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => { try { res.json({ success: true, data: await ProductPriceService.list(companyCode(req), (await customerScopeFromRequest(req)).branchId!, query(req)) }); } catch (error) { next(error); } },
  upsertPrice: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => { try { res.json({ success: true, data: await ProductPriceService.upsert(companyCode(req), (await customerScopeFromRequest(req)).branchId!, req.params.variantId, req.body, actor(req)) }); } catch (error) { next(error); } },
  listTemplates: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogService.listTemplates(companyCode(req), query(req)) });
    } catch (error) {
      next(error);
    }
  },

  createTemplate: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ success: true, data: await ProductCatalogService.createTemplate(companyCode(req), req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  updateTemplate: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogService.updateTemplate(companyCode(req), req.params.id, req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  listResources: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogResourceService.list(companyCode(req), req.params.kind, query(req)) });
    } catch (error) {
      next(error);
    }
  },

  createResource: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ success: true, data: await ProductCatalogResourceService.create(companyCode(req), req.params.kind, req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  updateResource: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogResourceService.update(companyCode(req), req.params.kind, req.params.id, req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  deleteResource: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogResourceService.delete(companyCode(req), req.params.kind, req.params.id) });
    } catch (error) {
      next(error);
    }
  },

  seedDefaults: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await CatalogSeedService.seedDefaults(companyCode(req), actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  list: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const company = companyCode(req);
      const branchId = req.query.branchId ? (await customerScopeFromRequest(req)).branchId : undefined;
      const result = await ProductCatalogService.list(company, query(req));
      const summaries = branchId ? await readCatalogBranchSummaries(company, branchId, result.items) : undefined;
      const items = summaries ? result.items.map(item => ({ ...item, branchSummary: summaries.get(String(item._id)) })) : result.items;
      res.json({ success: true, data: { ...result, items } });
    } catch (error) {
      next(error);
    }
  },

  get: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogService.get(companyCode(req), req.params.id) });
    } catch (error) {
      next(error);
    }
  },

  create: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ success: true, data: await ProductCatalogService.create(companyCode(req), req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  createSellableProduct: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const scope = await customerScopeFromRequest(req);
      res.status(201).json({ success: true, data: await ProductCatalogService.createWithPrice(companyCode(req), req.body, scope.branchId, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  bulkCreateWithVariants: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { variantPrices, ...input } = req.body || {};
      const priceContext = variantPrices === undefined ? undefined
        : { branchId: (await customerScopeFromRequest(req)).branchId!, prices: variantPrices };
      res.status(201).json({ success: true, data: await ProductCatalogService.bulkCreateWithVariants(companyCode(req), input, actor(req), priceContext) });
    } catch (error) {
      next(error);
    }
  },

  update: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogService.update(companyCode(req), req.params.id, req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  delete: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await ProductCatalogService.deleteProduct(companyCode(req), req.params.id, actor(req));
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  },

  createVariant: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ success: true, data: await ProductCatalogService.createVariant(companyCode(req), req.params.id, req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  createSellableVariant: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const scope = await customerScopeFromRequest(req);
      res.status(201).json({ success: true, data: await ProductCatalogService.createVariantWithPrice(companyCode(req), req.params.id, req.body, scope.branchId, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  createVariants: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.status(201).json({ success: true, data: await ProductCatalogService.createVariants(companyCode(req), req.params.id, req.body?.variants, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  updateVariant: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogService.updateVariant(companyCode(req), req.params.id, req.body, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  updateVariants: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogService.updateVariants(companyCode(req), req.body?.ids, req.body?.changes, actor(req)) });
    } catch (error) {
      next(error);
    }
  },

  deleteVariants: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await ProductCatalogService.deleteVariants(companyCode(req), req.body?.ids) });
    } catch (error) {
      next(error);
    }
  },
};
