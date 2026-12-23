
    return {
      success: false,
      message: "Location timestamp cannot be in the future"
    };
  }

  return {
    success: true,
    data: { latitude, longitude, recordedAt }
  };
};
