import { Request, Response } from "express";
import { provisionEvaluatorActors } from "../services/eval-actor.service";
import { validateEvaluatorActors } from "../validators/eval-actor.validator";

export const createEvaluatorActors = async (
  req: Request,
  res: Response
) => {
  const validation = validateEvaluatorActors(req.body);
  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: validation.message
    });
  }

  try {
    return res.status(201).json(
      await provisionEvaluatorActors(validation.data)
    );
  } catch (error) {
    console.error("Evaluator actor provisioning failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to provision evaluator actors"
    });
  }
};
