/**
 * Conversation Model
 * Links exactly two users in a DM conversation.
 *
 * WHY this model exists (vs. just querying Messages):
 * Without it, rendering "recent conversations" requires an expensive aggregation
 * across ALL messages every time. This model acts as a read-optimized index:
 * - One query gets all conversations with last message preview
 * - Unread counts are pre-computed per user (no COUNT(*) needed)
 */

const mongoose = require("mongoose");

const conversationSchema = new mongoose.Schema(
    {
        // Exactly two participants — sorted on creation for consistent lookups
        participants: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                required: true,
            },
        ],

        // Internal key for one unordered pair. Keep it out of API projections.
        conversationKey: { type: String, select: false },

        // Denormalized last message for sidebar preview
        // WHY denormalize? Avoids a JOIN/populate for every conversation in the list.
        // Trade-off: updated on every message send (write amplification — acceptable at this scale)
        lastMessage: {
            text: { type: String, default: "" },
            sender: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
            createdAt: { type: Date, default: Date.now },
        },

        // Per-user unread count stored as a Map
        // Key: userId (string), Value: unread message count
        // WHY Map? Avoids needing separate documents or complex queries per user
        unreadCounts: {
            type: Map,
            of: Number,
            default: {},
        },
    },
    { timestamps: true }
);

// Find all conversations for a user (sidebar query)
conversationSchema.index({ participants: 1 });

// Existing unkeyed conversations remain readable until separately backfilled.
conversationSchema.index(
    { conversationKey: 1 },
    { unique: true, partialFilterExpression: { conversationKey: { $type: "string" } } }
);

function pairKey(ids) {
    if (ids.length !== 2 || !ids.every(id => mongoose.isObjectIdOrHexString(id))) {
        throw new Error("Expected two valid participant IDs");
    }
    const pair = ids.map(id => String(id).toLowerCase()).sort();
    if (pair[0] === pair[1]) throw new Error("Participants must be distinct");
    return pair.join(":");
}

conversationSchema.pre("validate", function () {
    this.conversationKey = pairKey(this.participants);
});

conversationSchema.statics.forPair = async function (first, second) {
    const conversationKey = pairKey([first, second]);
    const participants = conversationKey.split(":");
    // Wait for Mongoose's default index build before accepting concurrent writes.
    await this.init();
    const existing = await this.findOne({ conversationKey }) ||
        await this.findOne({
            conversationKey: null,
            participants: { $all: participants, $size: 2 },
        });
    if (existing) return existing;

    try {
        return await this.create({
            participants,
            unreadCounts: new Map(participants.map(id => [id, 0])),
        });
    } catch (error) {
        // A simultaneous request may have inserted the same pair first.
        if (error.code !== 11000 || error.keyPattern?.conversationKey !== 1) throw error;
        const winner = await this.findOne({ conversationKey });
        if (!winner) throw error;
        return winner;
    }
};

// Sort conversations by most recent activity
conversationSchema.index({ updatedAt: -1 });

module.exports = mongoose.model("Conversation", conversationSchema);
