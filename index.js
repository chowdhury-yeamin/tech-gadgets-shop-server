const express = require("express");
const { MongoClient, ObjectId } = require("mongodb");
const cors = require("cors");
const morgan = require("morgan");
const rateLimit = require("express-rate-limit");
const Joi = require("joi");
require("dotenv").config();

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI;
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

const app = express();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
});

// Middleware
app.use(morgan("dev"));
app.use(limiter);
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());

const formatErrorResponse = (message, details = null) => {
  const response = { error: true, message };
  if (details) response.details = details;
  return response;
};

const formatSuccessResponse = (data, meta = null) => {
  const response = { data };
  if (meta) response.meta = meta;
  return response;
};

// DB
let client;
let db;
let productsCollection;

//schema for products
const productValidationSchema = Joi.object({
  title: Joi.string().required().trim(),
  shortDescription: Joi.string().optional().trim(),
  fullDescription: Joi.string().optional().trim(),
  price: Joi.number().required().min(0),
  category: Joi.string().required().trim(),
  image: Joi.string().required().trim(),
  rating: Joi.number().optional().min(0).max(5),
  reviews: Joi.number().optional().min(0),
  inStock: Joi.boolean().optional(),
  priority: Joi.string().optional().valid("low", "medium", "high"),
  specs: Joi.array().items(Joi.string()).optional(),
});

const validateProduct = (data) =>
  productValidationSchema.validate(data, { abortEarly: false });

// GET all products
app.get("/products", async (req, res) => {
  try {
    const filter = {};

    if (req.query.q) {
      filter.title = { $regex: req.query.q, $options: "i" };
    }

    if (req.query.category) filter.category = req.query.category;

    if (req.query.minPrice || req.query.maxPrice) {
      filter.price = {};
      if (req.query.minPrice)
        filter.price.$gte = parseFloat(req.query.minPrice);
      if (req.query.maxPrice)
        filter.price.$lte = parseFloat(req.query.maxPrice);
    }

    let sort = { createdAt: -1 };
    if (req.query.sort === "price_asc") sort = { price: 1 };
    else if (req.query.sort === "price_desc") sort = { price: -1 };
    else if (req.query.sort === "oldest") sort = { createdAt: 1 };

    const products = await productsCollection.find(filter).sort(sort).toArray();

    console.log("Products fetched:", products.length);

    res.json(formatSuccessResponse(products, { total: products.length }));
  } catch (err) {
    console.error(err);
    res.status(500).json(formatErrorResponse("Failed to fetch products"));
  }
});

app.get("/products/:id", async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id))
      return res.status(404).json(formatErrorResponse("Product not found"));

    const product = await productsCollection.findOne({ _id: new ObjectId(id) });
    if (!product)
      return res.status(404).json(formatErrorResponse("Product not found"));

    res.json(formatSuccessResponse(product));
  } catch (err) {
    console.error(err);
    res.status(500).json(formatErrorResponse("Failed to fetch product"));
  }
});

// POST new product
app.post("/products", async (req, res) => {
  try {
    const { error, value } = validateProduct(req.body);
    if (error) {
      const details = {};
      error.details.forEach((d) => {
        details[d.path.join(".")] = d.message;
      });
      return res
        .status(400)
        .json(formatErrorResponse("Validation failed", details));
    }

    const result = await productsCollection.insertOne({
      ...value,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const created = await productsCollection.findOne({
      _id: result.insertedId,
    });
    res.status(201).json(formatSuccessResponse(created));
  } catch (err) {
    console.error(err);
    res.status(500).json(formatErrorResponse("Failed to create product"));
  }
});

// PUT update product
app.put("/products/:id", async (req, res) => {
  try {
    const { error, value } = validateProduct(req.body);
    if (error) {
      const details = {};
      error.details.forEach((d) => {
        details[d.path.join(".")] = d.message;
      });
      return res
        .status(400)
        .json(formatErrorResponse("Validation failed", details));
    }

    const id = req.params.id;
    if (!ObjectId.isValid(id))
      return res.status(404).json(formatErrorResponse("Product not found"));

    const result = await productsCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { ...value, updatedAt: new Date() } },
      { returnDocument: "after" }
    );

    if (!result.value)
      return res.status(404).json(formatErrorResponse("Product not found"));

    res.json(formatSuccessResponse(result.value));
  } catch (err) {
    console.error(err);
    res.status(500).json(formatErrorResponse("Failed to update product"));
  }
});

app.delete("/products/:id", async (req, res) => {
  try {
    const id = req.params.id;
    if (!ObjectId.isValid(id))
      return res.status(404).json(formatErrorResponse("Product not found"));

    const result = await productsCollection.deleteOne({
      _id: new ObjectId(id),
    });
    if (result.deletedCount === 0)
      return res.status(404).json(formatErrorResponse("Product not found"));

    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json(formatErrorResponse("Failed to delete product"));
  }
});

// Start server
const start = async () => {
  try {
    client = new MongoClient(MONGO_URI, { connectTimeoutMS: 10000 });
    await client.connect();

    db = client.db("tech-gadgets-shop-db");
    productsCollection = db.collection("product");

    console.log("Connected to MongoDB");
    app.listen(PORT, () =>
      console.log(`Server running on http://localhost:${PORT}`)
    );
  } catch (err) {
    console.error("Startup error:", err);
    process.exit(1);
  }
};

process.on("SIGINT", async () => {
  console.log("Shutting down...");
  if (client) await client.close();
  process.exit(0);
});

start();
