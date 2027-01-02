/**
 * College Controller
 * Handles CRUD operations for colleges
 */

const College = require("../models/College");
const slugify = require("slugify");
const { body: bodyField } = require("express-validator");
const requestObjectId = require("../utils/requestObjectId");

// ===========================================
// GET ALL COLLEGES
// ===========================================

/**
 * Get all colleges
 * @route   GET /api/colleges
 * @access  Public
 */
const getColleges = async (req, res) => {
  try {
    const colleges = await College.find().sort({ name: 1 });
    res.json(colleges);
  } catch (err) {
    console.error("Error fetching colleges:", err.message);
    res.status(500).json({ message: "Error fetching colleges" });
  }
};

// ===========================================
// GET COLLEGE BY SLUG
// ===========================================

/**
 * Get a single college by slug
 * @route   GET /api/colleges/:slug
 * @access  Public
 */
const getCollegeBySlug = async (req, res) => {
  try {
    const college = await College.findOne({ slug: req.params.slug });

    if (!college) {
      return res.status(404).json({ message: "College not found" });
    }

    res.json(college);
  } catch (err) {
    console.error("Error fetching college:", err.message);
    res.status(500).json({ message: "Error fetching college" });
  }
};

// ===========================================
// ADD COLLEGE
// ===========================================

/**
 * Create a new college
 * @route   POST /api/colleges
 * @access  Admin only
 */
const addCollege = async (req, res) => {
  try {
    const { name, location, address, description, email, phone, websiteUrl } =
      req.body;

    // Validate required fields
    if (!name || !location) {
      return res.status(400).json({
        message: "Name and location are required",
      });
    }

    // Generate slug from name
    const slug = slugify(name, { lower: true, strict: true });

    // Check for duplicate
    const existingCollege = await College.findOne({ slug });
    if (existingCollege) {
      return res.status(400).json({
        message: "A college with this name already exists",
      });
    }

    // Get image URL from Cloudinary upload or request body
    const imageUrl = req.file ? req.file.path : req.body.imageUrl || null;

    // Create college
    const college = await College.create({
      name: name.trim(),
      slug,
      location: location.trim(),
      address: address?.trim(),
      description: description?.trim(),
      email: email?.trim(),
      phone: phone?.trim(),
      websiteUrl: websiteUrl?.trim(),
      imageUrl,
    });

    res.status(201).json(college);
  } catch (err) {
    console.error("Error creating college:", err.message);
    res.status(500).json({ message: "Error creating college" });
  }
};

// ===========================================
// UPDATE COLLEGE
// ===========================================

const editable = [
  "name", "location", "address", "description", "email", "phone", "websiteUrl", "imageUrl",
];

function isWebUrl(text) {
  try {
    const url = new URL(text);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

// Accept partial edits and image-only uploads. Never copy arbitrary request keys.
async function collegeChanges(body = {}, file) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (Object.keys(body).some(key => !editable.includes(key))) return null;

  const fields = {};
  for (const key of editable) {
    if (!Object.hasOwn(body, key)) continue;
    if (typeof body[key] !== "string") return null;
    fields[key] = body[key].trim();
  }
  if (file) {
    if (typeof file.path !== "string" || !isWebUrl(file.path)) return null;
    fields.imageUrl = file.path;
  }
  if (!Object.keys(fields).length) return null;
  if (fields.name !== undefined) {
    if (fields.name.length < 2 || fields.name.length > 200) return null;
    fields.slug = slugify(fields.name, { lower: true, strict: true });
    if (!fields.slug) return null;
  }
  if (fields.location !== undefined && (!fields.location || fields.location.length > 200)) return null;
  if (fields.description?.length > 2000) return null;
  if (fields.email) {
    const result = await bodyField("email").isEmail().run({ body: fields });
    if (!result.isEmpty()) return null;
  }
  if (fields.phone && !/^[+]?[\d\s()-]{10,20}$/.test(fields.phone)) return null;
  if (fields.websiteUrl && !isWebUrl(fields.websiteUrl)) return null;
  if (fields.imageUrl && !isWebUrl(fields.imageUrl)) return null;
  return fields;
}

/**
 * Update a college by ID
 * @route   PUT /api/colleges/:id
 * @access  Admin only
 */
const updateCollege = async (req, res) => {
  try {
    const id = requestObjectId(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid college ID" });

    const fields = await collegeChanges(req.body, req.file);
    if (!fields) {
      return res.status(400).json({ message: "Invalid or empty college update" });
    }

    const college = await College.findByIdAndUpdate(
      id,
      { $set: fields },
      { new: true, runValidators: true }
    );

    if (!college) {
      return res.status(404).json({ message: "College not found" });
    }

    res.json(college);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: "College name already in use" });
    }
    if (err.name === "ValidationError") {
      return res.status(400).json({ message: "Invalid college details" });
    }
    console.error("Error updating college");
    res.status(500).json({ message: "Error updating college" });
  }
};

// ===========================================
// DELETE COLLEGE
// ===========================================

/**
 * Delete a college by ID
 * @route   DELETE /api/colleges/:id
 * @access  Admin only
 */
const deleteCollege = async (req, res) => {
  try {
    const college = await College.findByIdAndDelete(req.params.id);

    if (!college) {
      return res.status(404).json({ message: "College not found" });
    }

    res.json({
      message: "College deleted successfully",
      college: { _id: college._id, name: college.name },
    });
  } catch (err) {
    console.error("Error deleting college:", err.message);
    res.status(500).json({ message: "Error deleting college" });
  }
};

module.exports = {
  addCollege,
  getColleges,
  updateCollege,
  deleteCollege,
  getCollegeBySlug,
};
