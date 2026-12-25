import rateLimit from "express-rate-limit";

const windowMs = 15 * 60 * 1000;

export const registrationRateLimit = rateLimit({
  windowMs,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many registration attempts. Try again later."
  }
});

export const loginRateLimit = rateLimit({
  windowMs,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts. Try again later."
  }
});
