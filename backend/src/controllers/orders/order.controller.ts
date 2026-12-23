
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve order"
    });
  }
};