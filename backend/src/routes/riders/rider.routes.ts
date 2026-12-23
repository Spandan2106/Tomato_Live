
router.post(
  "/location",
  authenticate,
  authorize("RIDER"),
  updateRiderLocationController
);

export default router;
