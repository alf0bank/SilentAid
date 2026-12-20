// Vendor dependency pinned at qrcode-generator 2.0.4 (MIT). No external QR services.
import qrcode from "./vendor/qrcode.js";
export function paymentQR(uri:string){
  if(!uri.startsWith("zcash:")||uri.length>1400)throw new Error("Invalid payment URI for QR.");
  const qr=qrcode(0,"M");qr.addData(uri,"Byte");qr.make();
  return qr.createDataURL(5,20);
}
