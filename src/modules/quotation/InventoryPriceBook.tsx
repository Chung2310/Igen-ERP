import { toast } from "../../pages/Toast";
import "./settings.css";
import { NotificationProvider, type Notify } from "./Feedback";
import PriceListPanel from "./PriceListPanel";
import QuotationScope from "./QuotationScope";

const notify: Notify = (message, type = "success") => toast[type](message);

export default function InventoryPriceBook() {
  return <QuotationScope><NotificationProvider notify={notify}><PriceListPanel onToast={notify} /></NotificationProvider></QuotationScope>;
}
