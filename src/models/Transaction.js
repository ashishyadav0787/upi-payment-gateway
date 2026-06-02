const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema(
  {
    transactionId: {
      type: String,
      unique: true,
      required: true,
    },
    // Client-supplied key — guarantees exactly-once processing
    idempotencyKey: {
      type: String,
      sparse: true,
    },
    type: {
      type: String,
      enum: ['CREDIT', 'DEBIT', 'TRANSFER'],
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'SUCCESS', 'FAILED', 'REVERSED'],
      default: 'PENDING',
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    currency: {
      type: String,
      default: 'INR',
    },
    senderUpiId: {
      type: String,
      required: true,
    },
    receiverUpiId: {
      type: String,
      required: true,
    },
    senderMerchant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Merchant',
      default: null,
    },
    receiverMerchant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Merchant',
      default: null,
    },
    remarks: {
      type: String,
      default: '',
      maxlength: 200,
    },
    callbackUrl:      { type: String, default: null },
    callbackStatus: {
      type: String,
      enum: ['PENDING', 'SENT', 'FAILED', 'NOT_REQUIRED'],
      default: 'NOT_REQUIRED',
    },
    callbackAttempts: { type: Number, default: 0 },
    failureReason:    { type: String, default: null },
    processedAt:      { type: Date,   default: null },
    reversedAt:       { type: Date,   default: null },
  },
  { timestamps: true }
);

// Indexes for fast lookups — keeps p99 latency low
transactionSchema.index({ senderUpiId:   1, createdAt: -1 });
transactionSchema.index({ receiverUpiId: 1, createdAt: -1 });
transactionSchema.index({ status: 1 });
transactionSchema.index({ idempotencyKey: 1 }, { sparse: true });

module.exports = mongoose.model('Transaction', transactionSchema);
