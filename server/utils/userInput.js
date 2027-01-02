const { Types } = require("mongoose");

function collegeId(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{24}$/i.test(value)) return null;
  return new Types.ObjectId(value);
}

function courseName(value) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > 100) return null;
  return value.trim();
}

const roles = new Set(["user", "counsellor", "admin"]);
const profile = ["name", "bio", "course", "year", "skills", "profilePic"];
const adminFields = [...profile, "username", "email", "college", "role", "rating", "password"];

// Build a new update from explicit fields. Requests cannot set internal account state.
function profileFields(body, admin = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  const allowed = admin ? adminFields : profile;
  if (!keys.length || keys.some(key => !allowed.includes(key))) return null;

  const out = {};
  for (const key of allowed) {
    if (!Object.hasOwn(body, key)) continue;
    const value = body[key];
    if (key === "skills") {
      if (!Array.isArray(value) || !value.every(v => typeof v === "string" && v.length <= 50)) return null;
      out.skills = value.map(v => v.trim());
    } else if (key === "rating") {
      if (!Number.isFinite(value) || value < 0 || value > 5) return null;
      out.rating = value;
    } else if (key === "college") {
      out.college = collegeId(value);
      if (!out.college) return null;
    } else if (key === "password") {
      if (typeof value !== "string" || !value.trim()) return null;
      out.password = value;
    } else {
      if (typeof value !== "string") return null;
      const text = value.trim();
      if (key === "role" && !roles.has(text)) return null;
      out[key] = text;
    }
  }
  return out;
}

module.exports = { collegeId, courseName, roles, profileFields };
