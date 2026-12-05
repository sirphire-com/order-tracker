# Sirphire Order Tracker – Free me live karne ke steps

> **Version 3 me kya naya hai:**
> - **500+ orders wale batch:** NOT SCANNED list ab dropdown hai (khol/band kar sakte ho). Aakhri digits likh ke label dhoondo. Ek baar me 50 rows dikhti hain, taaki phone hang na ho.
> - **Admin/Supervisor control:** kisi bhi order ya batch ke ruke hue orders ko kisi bhi stage pe bhejo (aage ya pichhe), ya cancel/clear karo. Ye Dashboard → Batch → **Manage** se, ya Search → **Admin control** se hota hai. Har badlaav remark me record hota hai.
> - **PRIORITY:** Dashboard ya Search se kisi order pe priority lagao. Ye scan screen pe purple box me dikhta hai ("Aapke stage pe" / "Aapke paas aane wala"), aur batch list me sabse upar aata hai.
>
> **Pehle se live hai? Naye version pe update aise karo (purana data safe rahega):**
> 1. Supabase → **SQL Editor → New query** → naya `supabase.sql` poora paste karo → **Run**.
> 2. GitHub repository me `app.js` aur `style.css` kholo → pencil (Edit) ya **Add file → Upload files** se nayi files daalo → **Commit changes**.
>    (`config.js` ko mat chhedna, usme aapki Supabase key hai.)
> 3. 1-2 minute baad phone pe app band karke dobara kholo.
>
> **Version 2 me kya naya hai:**
> - Batch slip scan karne pe batch khulta hai, aur orders apne aap aage nahi jaate. Har label scan karo. Jo baaki hain, unke **aakhri 4 digit bade** dikhte hain, taaki tray me jaldi mil jayein.
> - Jo label is stage pe ek baar scan ho gaya, wo dobara add nahi hota. Na same bande se, na doosre bande se, na naye batch me.
> - Pending aage carry forward nahi hota. Jo label scan nahi hue, wo usi ke paas dikhte hain jiske paas se aage nahi gaye.
> - **Remark**: har order aur batch pe agle stage ke liye remark likh sakte ho. Admin ko dashboard pe saari baatcheet dikhti hai.
> - Har batch kitne ka bana tha, aur abhi kaunse stage pe kiske paas kitne hain, ye dashboard pe dikhta hai.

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
- **Batch receive:** agla stage slip scan karta hai, to batch khul jata hai. Phir tray ke labels ek-ek scan karo.
  Jo label na mile, uske aakhri 4 digit dekh ke dhoondo, aur mil jaye to **Mil gaya, add** dabao.
  Agar sab gin liye hain, to **Bina scan kiye saare le liye** bhi kar sakte ho.
- **Remark:** scan ke baad ya batch ke andar agle stage ke liye status likho. Isse zubaani batane ki zarurat nahi padegi.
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
