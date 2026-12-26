import { NextFunction, Request, Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { createEvaluatorActors } from "../controllers/eval.controller";

const router = Router();

const requireEvaluatorMode = (
  _req: Request,
  res: Response,
  next: NextFunction
) => {
  if (process.env.EVAL_ENABLED !== "true") {
    return res.status(404).json({
      success: false,
      message: "Not found"
    });
  }
  return next();
};

const actorProvisioningRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many evaluator provisioning requests"
  }
});

router.post(
  "/actors",
  requireEvaluatorMode,
  actorProvisioningRateLimit,
  createEvaluatorActors
);

export default router;
