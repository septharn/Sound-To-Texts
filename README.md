# ถอดไฟล์เสียงเป็นข้อความ (รันในเบราว์เซอร์)

เว็บที่อ่านไฟล์ MP3 / M4A แล้วถอดเป็นข้อความด้วย Whisper โดยทำงานในเบราว์เซอร์ของผู้ใช้ทั้งหมด
ไม่มีเซิร์ฟเวอร์ ไม่มีค่าใช้จ่าย และไฟล์เสียงไม่ถูกอัปโหลดไปไหน

## ไฟล์ในโปรเจกต์

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | หน้าเว็บและสไตล์ |
| `app.js` | อ่านไฟล์เสียง แบ่งเป็นช่วง แสดงผล และบันทึก .txt / .srt |
| `worker.js` | รันโมเดล Whisper ผ่าน [Transformers.js](https://huggingface.co/docs/transformers.js) |

## วิธีเอาขึ้น GitHub Pages

1. สมัครและล็อกอิน GitHub แล้วกด **New repository** ตั้งชื่อ เช่น `audio2text` เลือก **Public**
2. กด **uploading an existing file** แล้วลากไฟล์ `index.html`, `app.js`, `worker.js`, `README.md` ใส่ จากนั้นกด **Commit changes**
3. ไปที่ **Settings → Pages**
4. ที่ **Build and deployment** เลือก Source เป็น **Deploy from a branch** เลือก branch `main` และโฟลเดอร์ `/ (root)` แล้วกด **Save**
5. รอ 1 ถึง 2 นาที เว็บจะอยู่ที่ `https://ชื่อผู้ใช้.github.io/audio2text/`

## ทดลองบนเครื่องก่อนอัปโหลด

เปิดไฟล์ตรง ๆ (`file://`) ไม่ได้ เพราะ Web Worker ต้องทำงานผ่านเว็บเซิร์ฟเวอร์ ให้รันคำสั่งนี้ในโฟลเดอร์โปรเจกต์

```
python -m http.server 8000
```

แล้วเปิด http://localhost:8000

## ข้อควรรู้

- ครั้งแรกที่ใช้แต่ละโมเดลจะดาวน์โหลดโมเดลจาก Hugging Face (tiny ~40 MB, base ~80 MB, small ~250 MB, large-v3-turbo ~800 MB) เบราว์เซอร์จะเก็บไว้ใช้ซ้ำ
- ภาษาไทยแนะนำ `small` ขึ้นไป ถ้าเครื่องมี GPU และใช้ Chrome หรือ Edge (รองรับ WebGPU) จะเร็วกว่าโหมด CPU มาก
- ไฟล์ยาวมาก (เกินหลายชั่วโมง) อาจใช้หน่วยความจำสูง ควรแบ่งไฟล์ก่อน
- ถ้าเปิดแล้วโหลดไลบรารีไม่ขึ้น ให้เปิด `worker.js` แล้วเปลี่ยนเลขเวอร์ชัน `@huggingface/transformers@3.5.1` เป็นเวอร์ชันล่าสุดบน npm
- เครดิตโมเดล: OpenAI Whisper (แปลงเป็น ONNX โดย onnx-community)
