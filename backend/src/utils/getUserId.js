const getUserId = (req) => {
  const userId = req.user?._id ?? req.user?.id;
  if (userId === undefined || userId === null) {
    throw new Error("Authenticated request is missing a user ID");
  }
  return userId;
};

module.exports = getUserId;
