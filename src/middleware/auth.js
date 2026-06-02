const jwt      = require('jsonwebtoken');
const Merchant = require('../models/Merchant');

// Verify JWT and attach merchant to request
const authenticate = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'No token provided' });
    }

    const token   = header.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const merchant = await Merchant.findById(decoded.id);
    if (!merchant || !merchant.isActive) {
      return res.status(401).json({ success: false, message: 'Invalid or inactive merchant' });
    }

    req.merchant = merchant;
    next();
  } catch (err) {
    const msg = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    return res.status(401).json({ success: false, message: msg });
  }
};

// Only KYC-verified merchants can initiate transfers
const requireKYC = (req, res, next) => {
  if (req.merchant.kycStatus !== 'VERIFIED') {
    return res.status(403).json({
      success: false,
      message: 'KYC verification required. Please submit KYC at POST /api/merchants/kyc',
    });
  }
  next();
};

module.exports = { authenticate, requireKYC };
