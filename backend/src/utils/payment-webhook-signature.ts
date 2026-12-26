import { createHmac, timingSafeEqual } from "crypto";

export const DEFAULT_PAYMENT_WEBHOOK_TOLERANCE_SECONDS = 300;

const UNIX_SECONDS_PATTERN = /^\d+$/;
const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/i;

export interface ParsedSignatureHeader {
  timestamp: number;
  signatures: string[];
}

export type SignatureVerificationResult =
  | { valid: true; timestamp: number }
  | {
      valid: false;
      reason:
        | "MISSING_SIGNATURE"
        | "INVALID_SIGNATURE_HEADER"
        | "STALE_TIMESTAMP"
        | "INVALID_SIGNATURE";
      message: string;
    };

export const getPaymentWebhookSecret = (): string | null => {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (typeof secret !== "string" || secret.length === 0) {
    return null;
  }
  return secret;
};

export const getPaymentWebhookToleranceSeconds = (): number => {
  const raw = process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_PAYMENT_WEBHOOK_TOLERANCE_SECONDS;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(
      "PAYMENT_WEBHOOK_TOLERANCE_SECONDS must be a positive integer"
    );
  }
  return parsed;
};

export const parseSignatureHeader = (
  header: string | undefined
): ParsedSignatureHeader | null => {
  if (typeof header !== "string") {
    return null;
  }

  const trimmedHeader = header.trim();
  if (!trimmedHeader) {
    return null;
  }

  const parts = trimmedHeader.split(",");
  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of parts) {
    const trimmedPart = part.trim();
    if (!trimmedPart) {
      return null;
    }

    const separatorIndex = trimmedPart.indexOf("=");
    if (separatorIndex <= 0) {
      return null;
    }

    const key = trimmedPart.slice(0, separatorIndex).trim();
    const value = trimmedPart.slice(separatorIndex + 1).trim();

    if (!key || !value) {
      return null;
    }

    if (key === "t") {
      if (timestamp !== null || !UNIX_SECONDS_PATTERN.test(value)) {
        return null;
      }
      const parsedTimestamp = Number(value);
      if (!Number.isSafeInteger(parsedTimestamp) || parsedTimestamp < 0) {
        return null;
      }
      timestamp = parsedTimestamp;
    } else if (key === "v1") {
      if (!HEX_SHA256_PATTERN.test(value)) {
        return null;
      }
      signatures.push(value.toLowerCase());
    }
  }

  if (timestamp === null || signatures.length === 0) {
    return null;
  }

  return { timestamp, signatures };
};

export const computeWebhookSignatureDigest = (
  timestamp: number,
  rawBody: Buffer,
  secret: string
): Buffer => {
  const prefix = Buffer.from(`${timestamp}.`, "utf8");
  const signedPayload = Buffer.concat([prefix, rawBody]);
  return createHmac("sha256", secret).update(signedPayload).digest();
};

export const computeWebhookSignature = (
  timestamp: number,
  rawBody: Buffer | string,
  secret: string
): string => {
  const bodyBuffer = Buffer.isBuffer(rawBody)
    ? rawBody
    : Buffer.from(rawBody, "utf8");
  return computeWebhookSignatureDigest(timestamp, bodyBuffer, secret).toString(
    "hex"
  );
};

export const verifyPaymentWebhookSignature = ({
  header,
  rawBody,
  secret,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = DEFAULT_PAYMENT_WEBHOOK_TOLERANCE_SECONDS
}: {
  header: string | undefined;
  rawBody: Buffer;
  secret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): SignatureVerificationResult => {
  if (!header || !header.trim()) {
    return {
      valid: false,
      reason: "MISSING_SIGNATURE",
      message: "Missing X-Signature header"
    };
  }

  const parsed = parseSignatureHeader(header);
  if (!parsed) {
    return {
      valid: false,
      reason: "INVALID_SIGNATURE_HEADER",
      message: "Invalid X-Signature header format"
    };
  }

  if (Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) {
    return {
      valid: false,
      reason: "STALE_TIMESTAMP",
      message: "Webhook signature timestamp is outside allowed tolerance"
    };
  }

  const expectedDigest = computeWebhookSignatureDigest(
    parsed.timestamp,
    rawBody,
    secret
  );

  let matched = false;
  for (const candidateHex of parsed.signatures) {
    const candidateDigest = Buffer.from(candidateHex, "hex");
    if (
      candidateDigest.length === expectedDigest.length &&
      timingSafeEqual(expectedDigest, candidateDigest)
    ) {
      matched = true;
    }
  }

  if (!matched) {
    return {
      valid: false,
      reason: "INVALID_SIGNATURE",
      message: "Invalid webhook signature"
    };
  }

  return { valid: true, timestamp: parsed.timestamp };
};
