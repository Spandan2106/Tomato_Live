
    return res.status(500).json({
      success: false,
      message: "Failed to update rider location"
    });
  }
};
