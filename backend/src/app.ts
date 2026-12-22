
app.use(helmet());
app.use(cors());

// Request body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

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

export default app;
