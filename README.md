# Global investment Track 

ปรึกษาการทำ Project ใหม่ครับ

This project was built with [Lovable](https://lovable.dev).

## GitHub Pages (เปิดให้ใช้งานได้จริง)

1. เปิด Project settings → Git → GitHub แล้วกด Connect (ระบบสร้างที่เก็บโค้ดส่วนตัวใหม่ในบัญชีคุณ)
2. ไปที่ Settings → Pages ของที่เก็บโค้ด แล้วเลือก Source เป็น **GitHub Actions**
3. เปิด Actions tab แล้วรันทีชือ **Deploy dashboard to GitHub Pages** (กด Run workflow)
4. เปิด **Update market data** ด้วย เพื่อดึงข้อมูลล่านสุด (อัตโนมัติ 05:00, 08:00, 09:00, 12:00, 15:00, 17:00, 18:00 น. จันทร์–เสาร์ เวลาไทย)

ที่อยู่เว็บจะเป็น `https://<ชื่อบัญชี>.github.io/<ชื่อที่เก็บโค้ด>/`

- ไฟล์ทีกินทีกินหน้า: `.github/workflows/deploy-pages.yml` คัด `public/dashboard` เป็นตั่วเว็บทังหมด
- ถ้าทียังเป็นส่วนตัว (private) ที่อยู่เว็บจะเปิดให้คนที่มีสทิธเิข้าที่เก็บโค้ดเท่านั้น on the Free plan — ตองการใหทุ้กคนเห็น ใหเปลียนที่เก็บโค้ดเป็น public

## ผลตอบแทนกองทุนบัวหลวง (BBLAM)

- เปิด `funds.html` จากแถบนำทาง เพื่อค้นหาและกรองกองทุน ดูตารางหรือการ์ดผลตอบแทนเทียบ Benchmark และส่วนต่างอัลฟ่า
- รายชื่อเริ่มต้นเปิดใช้ได้ทันที แต่ผลตอบแทนและความเสี่ยงที่ยังไม่ยืนยันแสดงเป็น `—` ไม่ใช่ตัวเลขสมมติ หมวดหมู่/นโยบายเริ่มต้นเป็นข้อมูลเบื้องต้นที่จะถูกแทนที่ด้วยข้อมูล SEC
- สมัคร SEC Open Data API ที่ https://secopendata.sec.or.th/ และขอสิทธิ Fund API v2 จาก developer portal
- ใน GitHub ของที่เก็บโค้ดนี้ เปิด **Settings → Secrets and variables → Actions → New repository secret** ตั้งชื่อ **SEC_API_KEY** และใส่ Subscription Key ของ SEC (อย่าใส่ในโค้ดหรือส่งในแชต)
- รัน **Actions → Update market data → Run workflow** สคริปต์จะดึงข้อมูล SEC ต่อจากข้อมูลตลาดและบันทึก `public/dashboard/data/funds.json` รอบตรวจข้อมูลคือ 05:00, 08:00, 09:00, 12:00, 15:00, 17:00, 18:00 น. จันทร์–เสาร์ เวลาไทย แต่ Factsheet เป็นข้อมูลรายเดือน ไม่ใช่เรียลไทม์
- เมื่อไม่มี Key หรือ API ล้มเหลว จะเก็บข้อมูลเดิมและวันที่เดิมไว้; บางกองทุนอาจไม่มีผลตอบแทนบางช่วง แสดง `—` และแยกชนิดหน่วยลงทุน ไม่รวมตัวเลขต่าง Class
- 3 ปีและ 5 ปีเป็นผลตอบแทนเฉลี่ยต่อปี; อัลฟ่าบนหน้านี้คือผลตอบแทนกองทุนลบ Benchmark เป็นจุดเปอร์เซ็นต์ ไม่ใช่อัลฟ่าที่ปรับความเสี่ยงแล้ว
- ตรวจสคริปต์ด้วย `python3 -m unittest discover -s scripts -p 'test_*.py'` และกฎการค้นหา/อัลฟ่าด้วย `bun test public/dashboard/assets/funds.test.js`

## เศรษฐกิจมหภาคและตลาดเครดิต (FRED)

- เปิด `macro.html` จากแถบนำทาง เพื่อดู Credit Risk Meter, Credit Spread ตามอันดับเครดิต (IG, BB, B, CCC, High Yield), ดัชนีความตึงเครียดทางการเงิน, Net Liquidity, สุขภาพธนาคารพาณิชย์ (เงินสำรอง เงินฝาก ยอดกู้จากเฟด หนี้ค้างชำระ), Yield Curve, เงินเฟ้อและตลาดแรงงานสหรัฐฯ
- เปิด `fx.html` (ปุ่ม 💱 ค่าเงิน) เพื่อดูอัตราแลกเปลี่ยนรายวัน USD/THB EUR/USD USD/JPY GBP/USD USD/CNY, ดัชนีดอลลาร์ถ่วงน้ำหนักการค้าของเฟด, DXY (ราคาตลาดจาก TradingView เพราะ FRED ไม่มี) และ Fed Swap Lines หน้านี้อ่านข้อมูลจาก `macro.json` ชุดเดียวกัน
- กล่อง **Dollar Drivers** สรุปปัจจัยหนุน/กดดันดอลลาร์จากปัจจัยเศรษฐกิจสหรัฐฯ โดยตรง 5 ด้าน: พันธบัตร 2 ปี, ดอกเบี้ยแท้จริง 10 ปี, การจ้างงานนอกภาคเกษตร, Fed Net Liquidity และ CPI รายปี พร้อมสัญญาณและเหตุผลรายปัจจัย โดยไม่ใช้ High Yield Spread เป็นตัวแทนความเสี่ยงภูมิรัฐศาสตร์
- เปิด `gold.html` (ปุ่ม 🥇 ทองคำ) เพื่อดูราคาทองคำ Spot และค่าประมาณทองคำแท่ง 96.5% เป็นเงินบาท เทียบกับดอกเบี้ยแท้จริง 10 ปี, DXY, เงินเฟ้อคาดการณ์, Net Liquidity ของเฟด และอัตราส่วนทองคำต่อเงิน (ราคา Spot จาก TradingView เพราะ FRED ไม่มี) และปริมาณทองคำที่กองทุน SPDR GLD ถือ (`scripts/update_gold.py` → `data/gold.json` ไม่ต้องใช้ API Key) และการซื้อทองคำของธนาคารกลางรายเดือนจาก IMF International Liquidity (`scripts/update_central_banks.py` → `data/central_banks.json` ไม่ต้องใช้ API Key; นับเฉพาะที่รายงานต่อ IMF)
- เปิด `sectors.html` (ปุ่ม 🏭 Sector Yield) เพื่อดู Earnings Yield และ Dividend Yield ของ 11 กลุ่มอุตสาหกรรมสหรัฐฯ เทียบพันธบัตรสหรัฐฯ 10 ปี พร้อมกราฟย้อนหลังราย Sector (`scripts/update_sectors.py` → `data/sectors.json` ไม่ต้องใช้ API Key; อ่านจากกองทุน Select Sector SPDR ผ่าน Yahoo Finance; ประวัติ Earnings Yield สะสมเพิ่มทุกรอบอัปเดต) ส่วนหน้า `macro.html` มีกราฟ Effective Yield ของหุ้นกู้ตามอันดับเครดิต (IG, BBB, BB, B, CCC, High Yield)
- กล่อง **สรุปตลาดและข่าวสำคัญ** แสดงพาดหัว RSS ไม่เกิน 6 ข่าว และสรุปภาวะตลาดรอบ **08:00** (สหรัฐฯ เมื่อคืน อังคาร–เสาร์) / **17:00** (เอเชียและไทย จันทร์–ศุกร์) เมื่อมี GitHub Secret `DEEPSEEK_API_KEY` ระบบใช้ DeepSeek Search API ค้นข่าว 6 กลุ่มต่อรอบจากสำนักข่าวและหน่วยงานที่กำหนด รับเฉพาะแหล่งที่มีวันที่ ไม่เกิน 72 ชั่วโมงและคะแนนความเกี่ยวข้องผ่านเกณฑ์ ไม่ดึงเนื้อหาบทความเต็ม บทสรุปเรียงเป็น ภาพรวม → รายดัชนีพร้อมเหตุผล (SET มีสูงสุด–ต่ำสุด, ตลาดที่ยังไม่ปิดแสดงว่า “ล่าสุด”) → ทองคำ น้ำมัน ค่าเงินบาท พันธบัตรสหรัฐฯ → แนวโน้ม → สิ่งที่ต้องจับตา → แหล่งอ้างอิง ตัวเลขราคาทุกตัวบนหน้าจอเขียนโดยสคริปต์จากข้อมูลของเว็บ DeepSeek เขียนเฉพาะเหตุผล ซึ่งตัวเลขในนั้นต้องตรงกับสินทรัพย์ของตัวเองหรืออยู่ในแหล่งที่อ้างอิง เหตุผลรายดัชนีที่ไม่ผ่านจะถูกตัดออกโดยคงตัวเลขไว้ (ไม่ได้รับประกันความถูกต้องของทุกความเห็นหรือเหตุผล) ค้นหาไม่สำเร็จใช้ RSS สำรอง; สรุปไม่ผ่านคงรอบเดิม งาน **Update market news** เริ่ม 07:35/16:35 น. แยกจากข้อมูลกองทุน/IMF/EIA และรีเฟรชราคาก่อนสรุป ทั้งสองงานใช้คิวเขียนเดียวกันเพื่อไม่ชนกัน และเผยแพร่ Pages เมื่อเสร็จสำเร็จ GitHub ไม่รับประกันเริ่มหรือเผยแพร่ตรงเวลา; หน้าจอแสดงเวลาสรุปจริงพร้อมวันที่ หมายเหตุเหลือ “ข้อมูลอาจคลาดเคลื่อน ไม่ใช่คำแนะนำการลงทุน” Search API มีค่าบริการแยกจากโทเค็นโมเดล ต้องตรวจยอดบัญชี DeepSeek ก่อนใช้งาน
- แท็บ **Performance** หน้าแรกสลับระหว่างดัชนีหลักโลกกับ **S&P 500 Sectors** ได้ โดย Sector ใช้ผลตอบแทนจากราคาปิดเป็นเงินดอลลาร์ของ Select Sector SPDR 11 กอง (ไม่รวมเงินปันผล) ช่วง MTD, 1M, 3M, 6M และ 12M จาก `sectors.json` ชุดเดียวกัน แสดงทั้งกราฟจัดอันดับและ Heatmap; กดชื่อ Sector ในหน้าแรกหรือตาราง **Sector Monitor** เพื่อเปิด `chart.html?s=…` ที่มีแท่งเทียน EMA50/200, RSI(14), แนวรับ/แนวต้าน และ Export PDF เหมือนสินทรัพย์อื่น โดยอ่าน OHLC จาก `data/assets/<ticker>.json` ที่สคริปต์ Sector สร้างจาก Yahoo Finance; หากไฟล์ข้อมูล Sector ใช้ไม่ได้ มุมมองดัชนีโลกยังทำงานตามปกติ และการดึงกองใดไม่สำเร็จจะคงกราฟเดิมของกองนั้นไว้
- หน้าเว็บเปิดใช้ได้ทันทีด้วยข้อมูลจริงที่เก็บไว้ใน `public/dashboard/data/macro.json`
- สมัคร FRED API Key ฟรีที่ https://fred.stlouisfed.org → My Account → API Keys → Request API Key
- ใน GitHub ของที่เก็บโค้ดนี้ เปิด **Settings → Secrets and variables → Actions → New repository secret** ตั้งชื่อ **FRED_API_KEY** และวาง Key (อย่าใส่ในโค้ดหรือส่งในแชต)
- `scripts/update_macro.py` รันในรอบเดียวกับ **Update market data**: มี Key จะดึงจาก FRED API โดยตรง; ไม่มี Key หรือ FRED ล้มเหลวจะใช้สำเนาข้อมูล FRED สาธารณะบน TradingView; ถ้าล้มเหลวทั้งคู่จะเก็บข้อมูลเดิมไว้ ที่มาของข้อมูลแสดงบนหน้าเว็บ
- เกณฑ์ Credit Risk Meter (US High Yield OAS): ต่ำกว่า 400 bps ปกติ · 400–499 เฝ้าระวัง · 500–699 ตึงเครียด · 700 ขึ้นไป วิกฤต
- ตรวจด้วย `python3 -m unittest discover -s scripts -p 'test_*.py'` และ `bun test public/dashboard/assets/macro.test.js`

## ตลาดพลังงานและค่าการกลั่น

- เปิด `energy.html` จากแถบนำทาง เพื่อดูราคา Brent, WTI, ส่วนต่าง Brent − WTI, ก๊าซธรรมชาติ Henry Hub และ TTF, ค่าการกลั่น 3:2:1 กับส่วนต่างเบนซิน/ดีเซล และสต็อก การผลิต อัตราการใช้กำลังการกลั่นของสหรัฐฯ
- `scripts/update_energy.py` รันในรอบเดียวกับ **Update market data** และไม่ต้องใช้ API Key: ราคาเป็นสัญญาล่วงหน้าเดือนใกล้สุดของ NYMEX ผ่าน TradingView ส่วนสต็อกรายสัปดาห์ดาวน์โหลดจาก EIA โดยตรง ถ้าแหล่งใดล้มเหลวจะเก็บข้อมูลเดิมของชุดนั้นไว้
- ค่าการกลั่น 3:2:1 = (เบนซิน 2 + ดีเซล 1 − WTI 3 บาร์เรล) ÷ 3 เป็นตัวแทนตลาดสหรัฐฯ ไม่ใช่ค่าการกลั่นสิงคโปร์ (GRM)
- สถานะค่าการกลั่นเทียบ Percentile 5 ปี: ไม่เกิน 15 ต่ำ · 16–59 ปกติ · 60–84 สูงกว่าปกติ · 85 ขึ้นไป สูงมาก
- แท็บ **เส้นทางเดินเรือ** แสดงจำนวนเรือผ่านช่องแคบฮอร์มุซ บับเอลมันเดบ คลองสุเอซ และแหลมกู๊ดโฮป (เฉลี่ย 7 วัน) จาก `scripts/update_shipping.py` ซึ่งไม่ต้องใช้ API Key: ดึงจาก IMF PortWatch ก่อน ถ้า IMF ไม่ตอบ (บริการนี้ติดโควตาบ่อย) ฮอร์มุซจะใช้สำเนาข้อมูล PortWatch ที่ hormuz.now ส่วนเส้นทางอื่นเก็บข้อมูลเดิมไว้ และเพิ่มจำนวนเรือจากสัญญาณ AIS ของ hormuz.now (CC BY 4.0) สำหรับวันที่ PortWatch ยังไม่เผยแพร่
- สถานะเส้นทางเดินเรือเทียบค่าเฉลี่ยปีก่อนหน้า: 80% ขึ้นไป ปกติ · 50–79% ลดลง · 20–49% ติดขัดมาก · ต่ำกว่า 20% หยุดชะงัก
- ตรวจด้วย `python3 -m unittest discover -s scripts -p 'test_*.py'` และ `bun test public/dashboard/assets/energy.test.js`

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/24a9f27b-2c19-4304-a94b-f04472d26732).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
