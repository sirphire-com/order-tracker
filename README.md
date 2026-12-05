# Sirphire Order Tracker – Free me live karne ke steps

Total kharcha: ₹0. Time: lagbhag 20-30 minute.
- **Supabase** (free) = database, jahan saare scans save honge
- **GitHub Pages** (free) = app ka link, jo team ke phone pe khulega

---

## Step 1: Database banao (Supabase)

1. https://supabase.com pe jao, **Start your project** dabao aur GitHub ya Google se sign up karo.
2. **New project** banao:
   - Name: `sirphire-tracker`
   - Database password: koi strong password (kahin likh ke rakho)
   - Region: **Mumbai (ap-south-1)**
3. 1-2 minute wait karo, jab tak project ready ho jaye.
4. Left menu me **SQL Editor** kholo, phir **New query** dabao.
5. `supabase.sql` file kholo, saara text copy karke yahan paste karo, aur **Run** dabao.
   "Success" aana chahiye.
6. Ab **Project Settings → API Keys** (ya upar **Connect** button) me jao aur do cheezein copy karo:
   - **Project URL** (jaise `https://abcdxyz.supabase.co`)
   - **anon / publishable key**. ⚠️ `service_role` ya `secret` key kabhi mat daalna.
7. `config.js` file ko Notepad me kholo aur dono cheezein paste karo:
   ```js
   window.APP_CONFIG = {
     SUPABASE_URL: "https://abcdxyz.supabase.co",
     SUPABASE_ANON_KEY: "yahan-anon-key"
   };
   ```
   File save karo.

## Step 2: App live karo (GitHub Pages)

1. https://github.com pe account banao (agar nahi hai).
2. Upar **+ → New repository** dabao:
   - Name: `order-tracker`
   - **Public** chuno (free Pages ke liye zaroori hai)
   - **Create repository** dabao
3. Repository page pe **uploading an existing file** link dabao.
4. Saari files drag karke daalo: `index.html`, `app.js`, `style.css`, `config.js`, `manifest.json`, `icon.svg`.
   (`supabase.sql` aur `README.md` daalne ki zaroorat nahi.) Phir **Commit changes** dabao.
5. **Settings → Pages** me jao:
   - Source: **Deploy from a branch**
   - Branch: **main**, folder **/ (root)**
   - **Save** dabao
6. 1-2 minute baad aapka link ready hoga:
   **`https://AAPKA-USERNAME.github.io/order-tracker/`**

## Step 3: Pehli baar chalana

1. Link apne phone pe kholo. **"Pehli baar setup"** screen aayegi: apna naam, mobile number aur PIN daalke master admin bano.
2. **Admin → Users** me har team member add karo: naam, mobile, PIN aur uska stage.
   Agar aap khud bhi scan karoge to apne user me bhi stage set kar do.
3. **Admin → Stages** me naam, order aur time limit check kar lo.
4. Team ke har phone pe link kholo → Chrome menu (⋮) → **Add to Home screen**. Ab ye app jaisa dikhega.
5. Pehli baar camera chalu karne pe browser permission maangega: **Allow** karna hai.

## Dry run kaise karein

- 20-30 orders ke saath pura flow chala ke dekho. Har stage wala apne phone se scan kare.
- **Ek-ek order mode:** label scan karo, order turant us bande ke naam ho jayega.
- **Batch banao mode:** tray ke orders scan karo → **Batch banao** → slip print karke tray pe lagao.
  Agla stage sirf slip ka barcode scan karega, aur saare orders ek saath uske paas aa jayenge.
- **Dashboard** pe live dekho kaunse stage pe kitne orders hain.
- **Search** me order ID ya AWB daalke poori timeline dekho.
- (Optional) **Admin → Import** me Shiprocket ki orders CSV daal do. Isse AWB aur order ID jud jayenge aur scan pe product ka naam dikhega.

## Zaroori baatein

- Jo order system me nahi hai, wo pehli baar scan hote hi apne aap ban jata hai.
- Dry run me ek order ka hamesha **ek hi barcode** scan karo: ya to AWB, ya order ID. Agar CSV import kiya hai to dono chalenge.
- Galti se scan ho jaye to **Undo** 10 minute ke andar kaam karta hai.
- Ek stage ka time limit cross ho gaya to order "Atke hue" me dikhega.
- Free Supabase project 7 din tak use na ho to pause ho jata hai. Roz use hoga to koi dikkat nahi.
  Pause ho jaye to Supabase dashboard me jaake **Restore** dabana hai.
- Repository public hai, to code sab dekh sakte hain, lekin **data nahi**. Data sirf login karke milta hai.

## Ye abhi nahi hai (next version)

- Shiprocket se orders apne aap aana (abhi CSV import hai)
- Internet chale jaye to offline scan
- Har bande ki performance report
