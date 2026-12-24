

    return res.status(response.status).json({
      success: result === "ACCEPTED",
      message: response.message
    });
  } catch (error) {
    console.error("Offer acceptance error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to accept dispatch offer"
    });
  }
};
