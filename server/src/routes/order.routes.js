import { Router } from "express";
import { createOrder, listOrders, getOrder, cancelOrder } from "../controllers/order.controller.js";
import { requireCustomer } from "../middleware/requireCustomer.js";
import { validate } from "../middleware/validate.js";
import { orderCustomerLimiter, orderIpLimiter } from "../middleware/rateLimit.js";
import { createOrderSchema } from "../validators/order.validator.js";

const router = Router();
router.use(requireCustomer);

router.post("/", orderIpLimiter, orderCustomerLimiter, validate(createOrderSchema), createOrder);
router.get("/", listOrders);
router.get("/:id", getOrder);
router.patch("/:id/cancel", cancelOrder);

export default router;
