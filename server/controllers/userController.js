import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';

const BCRYPT_SALT_ROUNDS = 12;

export async function createUser(req, res, next) {
  try {
    const { name, email, password, role } = req.body;

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ message: 'A user with this email already exists' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    const user = await User.create({
      name,
      email,
      passwordHash,
      role,
    });

    return res.status(201).json({ user: user.toJSON() });
  } catch (err) {
    return next(err);
  }
}

export async function listUsers(req, res, next) {
  try {
    if (req.user.role === 'admin') {
      const users = await User.find()
        .select('_id name email role createdAt')
        .sort({ createdAt: -1 });
      return res.status(200).json({ users });
    }

    // Organizers only see participant IDs and names so emails and roles stay private.
    const participants = await User.find({ role: 'participant' })
      .select('_id name')
      .sort({ name: 1 });
    return res.status(200).json({ users: participants });
  } catch (err) {
    return next(err);
  }
}
