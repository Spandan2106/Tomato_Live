
import express from "express";
import cors from "cors";
import helmet from "helmet";
import healthRoutes from "./routes/health.routes";
import authRoutes from "./routes/auth.routes";
import userRoutes from "./routes/user.routes";
import orderRoutes from "./routes/orders/order.routes";
import riderRoutes from "./routes/riders/rider.routes";
import menuRoutes from "./routes/menu.routes";
import adminRoutes from "./routes/admin/admin.routes";
import evalRoutes from "./routes/eval.routes";
import paymentRoutes from "./routes/payments/payment.routes";
import supportRoutes from "./routes/support/support.routes";

const app = express();

const trustProxyHops = process.env.TRUST_PROXY_HOPS === undefined
  ? 0
  : Number(process.env.TRUST_PROXY_HOPS);
if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY_HOPS must be a non-negative integer");
}
app.set("trust proxy", trustProxyHops);

const corsOrigins = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);

// Security middleware
app.use(helmet());
app.use(cors({
  origin: corsOrigins.length > 0 ? corsOrigins : false
}));

// Mount payment webhook routes before express.json() to preserve raw request bytes.
app.use("/api/payments", paymentRoutes);

// Request body parsing
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

// Health check routes
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Tomato Live API is running",
    timestamp: new Date().toISOString()
  });
});

app.use("/health", healthRoutes);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/menu", menuRoutes);
app.use("/api/riders", riderRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/eval", evalRoutes);
app.use("/api/support", supportRoutes);

export default app;
