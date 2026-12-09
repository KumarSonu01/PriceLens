const authorizeRoles =
  (...roles) => {
    return (
      req,
      res,
      next
    ) => {
      if (!req.user) {
        return res.status(401).json({
          message: "Authentication is required",
          code: "AUTH_REQUIRED",
        });
      }

      if (
        !roles.includes(
          req.user.role
        )
      ) {
        return res.status(403).json({
          message: "Administrator access is required",
          code: "ADMIN_REQUIRED",
        });
      }

      next();
    };
  };

module.exports =
  authorizeRoles;