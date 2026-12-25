
import { Router } from "express";
import {
  register,
  login
} from "../controllers/auth.controller";
} from "../middleware/auth-rate-limit.middleware";

const router = Router();

router.post("/register", registrationRateLimit, register);
router.post("/login", loginRateLimit, login);

export default router;
