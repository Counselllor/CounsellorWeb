const cloudinary = require("cloudinary").v2;
const multer = require("multer");

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const maxBytes = 5 * 1024 * 1024;
const parse = multer({
  storage: multer.memoryStorage(),
  // Busboy signals the limit at equality. Allow exactly 5 MiB.
  limits: { fileSize: maxBytes + 1, files: 1, fields: 32, fieldSize: 1024 * 1024 },
});

function matchesHeader({ mimetype, buffer }) {
  switch (mimetype) {
    case "image/jpeg":
      return buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
    case "image/png":
      return buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    case "image/webp":
      return buffer.toString("latin1", 0, 4) === "RIFF" &&
        buffer.toString("latin1", 8, 12) === "WEBP";
    default:
      return false;
  }
}

function storeImage(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      resource_type: "image",
      folder:
      process.env.NODE_ENV === "production" ? "counsellor/colleges" : "counsellor/testing",
      allowed_formats: ["jpg", "jpeg", "png", "webp"],
      transformation: [{ width: 800, height: 600, crop: "limit" }, { quality: "auto" }],
      timeout: 30000,
    }, (error, result) => {
      if (error || !result?.secure_url?.startsWith("https://")) {
        return reject(new Error("Image upload failed"));
      }
      resolve(result);
    });
    stream.once("error", reject);
    stream.end(buffer);
  });
}

// Keep the existing routes and controller contract, including optional images.
const uploadCollegeImage = {
  single(field) {
    const read = parse.single(field);
    return (req, res, next) => read(req, res, async (error) => {
      if (error?.code === "LIMIT_FILE_SIZE" || req.file?.size > maxBytes) {
        return res.status(413).json({ message: "Image must be at most 5 MiB" });
      }
      if (error) {
        if (error instanceof multer.MulterError) {
          return res.status(400).json({ message: "Invalid upload fields" });
        }
        return next(error);
      }
      if (!req.file) return next();
      if (!matchesHeader(req.file)) {
        return res.status(415).json({ message: "Expected a JPEG, PNG or WebP image" });
      }
      try {
        const result = await storeImage(req.file.buffer);
        // Automatic format selection belongs on the delivery URL.
        req.file.path = result.secure_url.replace("/image/upload/", "/image/upload/f_auto/");
        req.file.filename = result.public_id;
      } catch {
        return res.status(502).json({ message: "Image upload failed" });
      } finally {
        delete req.file.buffer;
      }
      return next();
    });
  },
};

module.exports = { cloudinary, uploadCollegeImage };
