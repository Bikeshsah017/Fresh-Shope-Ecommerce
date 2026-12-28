import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, api, useShop } from "../../frontend/src/state";
import { Form, Field } from "../../frontend/src/customer";
export function BannerEditor() {
  const banners = useQuery({
    queryKey: ["banners"],
    queryFn: () => get("/banners"),
  });
  const [index, I] = useState(0);
  const v = banners.data?.[index];
  const { notify } = useShop();
  return (
    <details>
      <summary>Homepage banners</summary>
      <label>
        Banner
        <select value={index} onChange={(e) => I(Number(e.target.value))}>
          {banners.data?.map((b: any, i: number) => (
            <option value={i} key={b._id}>
              {b.copy[0]}
            </option>
          ))}
        </select>
      </label>
      {v && (
        <Form
          key={v._id}
          label="Update banner"
          submit={async (f) => {
            await api.put("/banners/" + v._id, {
              copy: Array.from({ length: 6 }, (_, i) => f["part" + i]),
            });
            await banners.refetch();
            notify("Banner saved");
          }}
        >
          {[
            "Collection",
            "Heading",
            "Second line",
            "Description",
            "Button label",
            "Shop destination",
          ].map((label, i) => (
            <Field
              key={label}
              name={"part" + i}
              label={label}
              defaultValue={v.copy[i]}
            />
          ))}
        </Form>
      )}
    </details>
  );
}
