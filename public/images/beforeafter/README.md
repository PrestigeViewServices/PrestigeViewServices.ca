# Before / After photos

`window-before.jpg` and `window-after.jpg` are one real job: the same window
and the siding around it, photographed minutes apart before and after the
wash. They power the draggable slider on the home page and on the **House
Washing** service page (`/services/house-washing`).

## Adding another pair

1. Use a **before** and an **after** photo of the *same* spot from the
   *same* angle. Two photos that only look alike are not a pair.
2. Check both at full size. No house number, plate, child or customer
   detail may be readable.
3. Drop them in this folder and render
   `<BeforeAfterSlider .../>` (`components/ui/before-after-slider.tsx`)
   where the pair should show.

**Tips**

- Use the same crop and zoom for both so the slider lines up. If the before
  photo was framed wider, pass `beforeCrop` to the slider instead of
  editing the file.
- Photos are served through the image optimiser, so a large original is
  fine.
