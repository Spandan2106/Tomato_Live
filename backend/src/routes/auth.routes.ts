
import { Router } from "express";
import {
  register,
  login
} from "../controllers/auth.controller";

const router = Router();

router.post("/register", register);
router.post("/login", login);
router.post("/register", registrationRateLimit, register);
router.post("/login", loginRateLimit, login);

export default router;
