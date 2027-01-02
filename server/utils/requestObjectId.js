const { Types } = require("mongoose");

// Accept only a single 24-digit hexadecimal ID from a request.
module.exports = function requestObjectId(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{24}$/i.test(value)) return null;
  return new Types.ObjectId(value);
};
