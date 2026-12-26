import mongoose from "mongoose";

// Owner-recorded shop expenses: just what was bought and what it cost
// (e.g. item "5 kg chicken", rate 900), with an optional note. The
// business date is the Asia/Kolkata calendar day the owner added it,
// set server-side — the client never sends a date.
const expenseSchema = new mongoose.Schema(
  {
    item: { type: String, required: true, trim: true, maxlength: 80 },
    rate: { type: Number, required: true, min: 0.01, max: 100000 },
    note: { type: String, default: "", trim: true, maxlength: 300 },
    // IST business date, "YYYY-MM-DD" — the calendar groups by this.
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
      index: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model("Expense", expenseSchema);
