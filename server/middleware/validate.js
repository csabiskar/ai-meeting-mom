const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      return res.status(400).json({
        message: details[0]?.message || 'Validation failed',
        details,
      });
    }
    req.body = parsed.data;
    return next();
  };
}

export function validateObjectId(paramName = 'id') {
  return (req, res, next) => {
    const value = req.params[paramName];
    if (typeof value !== 'string' || !OBJECT_ID_REGEX.test(value)) {
      return res.status(400).json({ message: `Invalid ${paramName}` });
    }
    return next();
  };
}
