package com.mathepx.dersplanlayicim;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Uygulama içi tarayıcı window.print() çağrısını desteklemez. Bu eklenti sayfayı Android yazdırma servisine gönderir:
 * yazdırma CSS'i (yalnızca sayfalı önizleme) uygulanır; kullanıcı yazıcı ya da "PDF olarak kaydet" seçer.
 */
@CapacitorPlugin(name = "Yazdir")
public class YazdirPlugin extends Plugin {

    @PluginMethod
    public void yazdir(PluginCall call) {
        final String ad = call.getString("ad", "Ders Programı");
        final boolean yatay = Boolean.TRUE.equals(call.getBoolean("yatay", false));
        getActivity().runOnUiThread(() -> {
            try {
                WebView web = getBridge().getWebView();
                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = web.createPrintDocumentAdapter(ad);
                PrintAttributes.MediaSize boyut = yatay ? PrintAttributes.MediaSize.ISO_A4.asLandscape() : PrintAttributes.MediaSize.ISO_A4;
                PrintAttributes ozellik = new PrintAttributes.Builder()
                        .setMediaSize(boyut)
                        .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build();
                pm.print(ad, adapter, ozellik);
                call.resolve();
            } catch (Exception e) {
                call.reject("Yazdırma başlatılamadı", e);
            }
        });
    }
}
