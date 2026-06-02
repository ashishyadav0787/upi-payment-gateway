const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');

const merchantSchema = new mongoose.Schema(
  {
    merchantId: {
      type: String,
      unique: true,
      required: true,
    },
    businessName: {
      type: String,
      required: [true, 'Business name is required'],
      trim: true,
    },
    ownerName: {
      type: String,
      required: [true, 'Owner name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      required: [true, 'Phone is required'],
      unique: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: 6,
      select: false,
    },
    upiId: {
      type: String,
      unique: true,
    },
    kycStatus: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      default: 'PENDING',
    },
    gstin:     { type: String, default: null },
    panNumber: { type: String, default: null },
    walletBalance: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    category: {
      type: String,
      enum: ['RETAIL', 'FOOD', 'SERVICES', 'ECOMMERCE', 'OTHER'],
      default: 'RETAIL',
    },
  },
  { timestamps: true }
);

// Hash password before save
merchantSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Auto-generate UPI ID
merchantSchema.pre('save', function (next) {
  if (!this.upiId) {
    const handle = process.env.UPI_HANDLE || 'bharatpe';
    this.upiId = `${this.merchantId}@${handle}`;
  }
  next();
});

merchantSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('Merchant', merchantSchema);
