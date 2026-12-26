import { Request, Response } from "express";
import { validateSupportAskBody } from "../../validators/support.validator";
import {
  getLatestCustomerOrderId,
  getSupportOrderFacts
} from "../../repositories/support/support.repository";
import {
  generateSupportAnswer,
  GenerateSupportAnswerOptions,
  SupportAiError
} from "../../services/support/support-ai.service";
import type { SupportAskResponseData } from "../../types/support/support.types";

const notFound = (res: Response): void => {
  res.status(404).json({
    success: false,
    message: "Order not found"
  });
};

export interface SupportControllerDeps {
  findLatestOrderId?: typeof getLatestCustomerOrderId;
  loadOrderFacts?: typeof getSupportOrderFacts;
  generateAnswer?: (
    question: string,
    facts: Parameters<typeof generateSupportAnswer>[1],
    options?: GenerateSupportAnswerOptions
  ) => ReturnType<typeof generateSupportAnswer>;
}

export const createAskSupportController = (
  deps: SupportControllerDeps = {}
) => {
  const findLatestOrderId = deps.findLatestOrderId ?? getLatestCustomerOrderId;
  const loadOrderFacts = deps.loadOrderFacts ?? getSupportOrderFacts;
  const generateAnswer = deps.generateAnswer ?? generateSupportAnswer;

  return async (req: Request, res: Response): Promise<void> => {
    const customerId = req.user?.id;
    if (!customerId) {
      res.status(401).json({
        success: false,
        message: "Authentication required"
      });
      return;
    }

    const validation = validateSupportAskBody(req.body);
    if (!validation.ok) {
      res.status(400).json({
        success: false,
        message: validation.message
      });
      return;
    }

    try {
      const targetOrderId =
        validation.data.orderId ?? (await findLatestOrderId(customerId));

      if (!targetOrderId) {
        notFound(res);
        return;
      }

      const facts = await loadOrderFacts(targetOrderId, customerId);
      if (!facts) {
        notFound(res);
        return;
      }

      const { answer, model } = await generateAnswer(
        validation.data.question,
        facts
      );

      const data: SupportAskResponseData = {
        orderId: facts.order.id,
        answer,
        status: facts.order.status,
        paymentStatus: facts.order.paymentStatus,
        delayReason: facts.delay,
        tracking: facts.tracking,
        unavailableFields: facts.unavailableFields,
        model
      };

      res.status(200).json({
        success: true,
        data
      });
    } catch (error) {
      if (error instanceof SupportAiError) {
        console.error("Support AI request failed:", error.code);
        res.status(error.statusCode).json({
          success: false,
          message: error.message
        });
        return;
      }

      console.error("Support request failed:", error);
      res.status(500).json({
        success: false,
        message: "Failed to process support request"
      });
    }
  };
};

export const askSupportController = createAskSupportController();
