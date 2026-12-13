# Ortak harita kiti (illüstratif)

Kıyılar elle yaklaşıklanmış, istasyon koordinatları gerçektir. Her parça bir `<svg>` içine olduğu gibi yapıştırılır.
Sınıflar: `.sea` (arka plan dikdörtgeni = su), `.land`, `.road`, hat yolları `stroke` rengiyle gelir. Renkleri helmet'te sınıfla ya da doğrudan `fill`/`stroke` vererek değiştirin; HAT RENKLERİNİ DEĞİŞTİRMEYİN.


## Kırpım `near` (390×560)

```html
<svg viewBox="0 0 390 560" width="390" height="560" aria-hidden="true">
<rect class="sea" width="390" height="560" fill="#a8cdea"></rect>
<path class="land" d="M898.7,723.9L474.8,723.9L474.8,634L305.2,589L271.3,521.6L313.7,442.9L262.8,398L186.5,409.2L152.6,364.3L169.6,319.3L182.3,280L156.8,257.5L131.4,235.1L101.7,201.3L72.1,156.4L33.9,128.3L46.6,94.6L17,27.2L12.7,-40.3L42.4,-96.4L63.6,-141.4L101.7,-186.3L161.1,-231.3L245.9,-287.5L305.2,-332.4L394.2,-399.9L440.9,-512.2L491.7,-624.6L517.2,-737L542.6,-905.5L898.7,-905.5Z" fill="#f2efe6"></path>
<path class="land" d="M-881.7,218.2L-500.2,162L-440.9,139.5L-330.7,139.5L-245.9,133.9L-178,111.4L-156.8,60.9L-148.4,10.3L-165.3,-23.4L-212,-29L-254.3,-40.3L-305.2,-74L-373,-130.2L-457.8,-203.2L-542.6,-276.2L-610.4,-338L-576.5,-360.5L-500.2,-315.6L-415.4,-248.1L-330.7,-163.9L-271.3,-105.4L-220.4,-90.8L-161.1,-124.5L-93.3,-208.8L-46.6,-265L17,-310L118.7,-343.7L195,-366.1L262.8,-467.3L322.2,-568.4L339.1,-680.8L390,-793.2L407,-905.5L-881.7,-905.5Z" fill="#f2efe6"></path>
<path class="road" d="M148.4,246.3L165.3,280L182.3,299.1" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M169.6,257.5L220.4,249.7L284,240.7L347.6,235.1" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M195,285.6L207.7,313.7L220.4,341.8L233.2,375.5" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M182.3,280L186.5,319.3L186.5,353L182.3,381.1" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M195,268.8L220.4,280L245.9,296.9L279.8,319.3" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M122.9,190.1L220.4,150.8L347.6,117.1L474.8,122.7" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M122.9,150.8L127.2,94.6L135.7,27.2" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M284,240.7L390,324.9L508.7,398L602,442.9" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M228.9,212.6L224.7,162L220.4,72.1" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M203.5,369.9L262.8,353L322.2,336.2" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="M4" d="M152.7,267L221.7,159.8L343.4,135.8L486.4,185.7L563.4,230.2" fill="none" stroke="#e91e76" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="MARMARAY" d="M221.7,159.8L93.8,-125.9L-238.3,-8.6L-436.2,108.5" fill="none" stroke="#1d4ed8" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="M2" d="M-436.2,108.5L-367,33.1L-318.6,-90.2L-264.1,-156L-154.5,-270.6L-140.9,-433L-96.1,-562.9L58.7,-613.4L82.2,-700.7" fill="none" stroke="#009944" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="T1" d="M-238.3,-8.6L-248.6,-86.6L-196.2,-141.3L-123.4,-191.5L-95.7,-222.2" fill="none" stroke="#004f7d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="F1" d="M-95.7,-222.2L-154.5,-270.6" fill="none" stroke="#7c7358" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_KARAKOY" d="M157.7,244Q-33.9,128.3 -233.2,-79.6" fill="none" stroke="#0369a1" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_EMINONU" d="M157.7,244Q-59.3,173.2 -258.6,-34.6" fill="none" stroke="#0369a1" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_BESIKTAS" d="M157.7,244Q67.8,-62.7 21.2,-298.7" fill="none" stroke="#0369a1" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="BUS_GZ1" d="M166.2,268.8L284,240.7L390,324.9L508.7,398" fill="none" stroke="#b45309" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
</svg>
```

Noktalar (x,y): kadikoyIskele=157.7,244 · kadikoyM4=152.7,267 · ayrilik=221.7,159.8 · acibadem=343.4,135.8 · unalan=486.4,185.7 · goztepeM4=563.4,230.2 · uskudar=93.8,-125.9 · sirkeci=-238.3,-8.6 · yenikapi=-436.2,108.5 · vezneciler=-367,33.1 · halic=-318.6,-90.2 · sishane=-264.1,-156 · taksim=-154.5,-270.6 · osmanbey=-140.9,-433 · sisli=-96.1,-562.9 · gayrettepe=58.7,-613.4 · levent=82.2,-700.7 · karakoyT1=-248.6,-86.6 · tophane=-196.2,-141.3 · findikli=-123.4,-191.5 · kabatas=-95.7,-222.2 · karakoyIskele=-233.2,-79.6 · eminonuIskele=-258.6,-34.6 · besiktasIskele=21.2,-298.7 · rihtim=166.2,268.8 · altiyol=205.2,290.1 · sogutlucesme=284,240.7 · kiziltoprak=390,324.9 · goztepe=508.7,398 · moda=188.2,339.6 · user=188.2,299.1

## Kırpım `city` (390×560)

```html
<svg viewBox="0 0 390 560" width="390" height="560" aria-hidden="true">
<rect class="sea" width="390" height="560" fill="#a8cdea"></rect>
<path class="land" d="M491.1,586.3L346.7,586.3L346.7,555.7L288.9,540.4L277.3,517.4L291.8,490.6L274.4,475.3L248.4,479.1L236.9,463.8L242.7,448.5L247,435.1L238.3,427.4L229.7,419.8L219.6,408.3L209.4,393L196.4,383.4L200.8,371.9L190.7,348.9L189.2,325.9L199.3,306.8L206.6,291.5L219.6,276.2L239.8,260.9L268.7,241.7L288.9,226.4L319.2,203.4L335.1,165.1L352.4,126.8L361.1,88.6L369.8,31.1L491.1,31.1Z" fill="#f2efe6"></path>
<path class="land" d="M-115.6,414L14.4,394.9L34.7,387.2L72.2,387.2L101.1,385.3L124.2,377.6L131.4,360.4L134.3,343.2L128.6,331.7L112.7,329.8L98.2,325.9L80.9,314.5L57.8,295.3L28.9,270.4L0,245.5L-23.1,224.5L-11.6,216.8L14.4,232.1L43.3,255.1L72.2,283.8L92.4,303.7L109.8,308.7L130,297.2L153.1,268.5L169,249.4L190.7,234.1L225.3,222.6L251.3,214.9L274.4,180.4L294.7,146L300.4,107.7L317.8,69.4L323.6,31.1L-115.6,31.1Z" fill="#f2efe6"></path>
<path class="road" d="M235.4,423.6L241.2,435.1L247,441.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M242.7,427.4L260,424.7L281.7,421.7L303.3,419.8" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M251.3,437L255.7,446.6L260,456.1L264.3,467.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M247,435.1L248.4,448.5L248.4,460L247,469.5" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M251.3,431.2L260,435.1L268.7,440.8L280.2,448.5" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M226.8,404.4L260,391L303.3,379.6L346.7,381.5" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M226.8,391L228.2,371.9L231.1,348.9" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M281.7,421.7L317.8,450.4L358.2,475.3L390,490.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M262.9,412.1L261.4,394.9L260,364.2" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M254.2,465.7L274.4,460L294.7,454.2" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="M4" d="M236.9,430.6L260.4,394.1L301.9,385.9L350.6,402.9L376.9,418.1" fill="none" stroke="#e91e76" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="MARMARAY" d="M260.4,394.1L216.8,296.8L103.7,336.7L36.3,376.6" fill="none" stroke="#1d4ed8" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="M2" d="M36.3,376.6L59.8,351L76.3,308.9L94.9,286.5L132.3,247.5L136.9,192.1L152.2,147.9L204.9,130.7L212.9,100.9" fill="none" stroke="#009944" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="T1" d="M103.7,336.7L100.2,310.2L118,291.5L142.8,274.4L152.3,264" fill="none" stroke="#004f7d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="F1" d="M152.3,264L132.3,247.5" fill="none" stroke="#7c7358" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_KARAKOY" d="M238.6,422.8Q173.3,383.4 105.4,312.5" fill="none" stroke="#0369a1" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_EMINONU" d="M238.6,422.8Q164.7,398.7 96.8,327.9" fill="none" stroke="#0369a1" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_BESIKTAS" d="M238.6,422.8Q208,318.3 192.1,237.9" fill="none" stroke="#0369a1" stroke-width="4" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="BUS_GZ1" d="M241.5,431.2L281.7,421.7L317.8,450.4L358.2,475.3" fill="none" stroke="#b45309" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></path>
</svg>
```

Noktalar (x,y): kadikoyIskele=238.6,422.8 · kadikoyM4=236.9,430.6 · ayrilik=260.4,394.1 · acibadem=301.9,385.9 · unalan=350.6,402.9 · goztepeM4=376.9,418.1 · uskudar=216.8,296.8 · sirkeci=103.7,336.7 · yenikapi=36.3,376.6 · vezneciler=59.8,351 · halic=76.3,308.9 · sishane=94.9,286.5 · taksim=132.3,247.5 · osmanbey=136.9,192.1 · sisli=152.2,147.9 · gayrettepe=204.9,130.7 · levent=212.9,100.9 · karakoyT1=100.2,310.2 · tophane=118,291.5 · findikli=142.8,274.4 · kabatas=152.3,264 · karakoyIskele=105.4,312.5 · eminonuIskele=96.8,327.9 · besiktasIskele=192.1,237.9 · rihtim=241.5,431.2 · altiyol=254.8,438.5 · sogutlucesme=281.7,421.7 · kiziltoprak=317.8,450.4 · goztepe=358.2,475.3 · moda=249,455.4 · user=249,441.6

## Kırpım `desk` (1280×800)

```html
<svg viewBox="0 0 1280 800" width="1280" height="800" aria-hidden="true">
<rect class="sea" width="1280" height="800" fill="#a8cdea"></rect>
<path class="land" d="M1392.9,1198.4L1016.5,1198.4L1016.5,1118.5L865.9,1078.6L835.8,1018.7L873.4,948.9L828.2,909L760.5,918.9L730.4,879L745.4,839.1L756.7,804.2L734.1,784.2L711.5,764.3L685.2,734.3L658.8,694.4L624.9,669.4L636.2,639.5L609.9,579.6L606.1,519.8L632.5,469.9L651.3,429.9L685.2,390L737.9,350.1L813.2,300.2L865.9,260.3L944.9,200.4L986.4,100.6L1031.5,0.8L1054.1,-99L1076.7,-248.7L1392.9,-248.7Z" fill="#f2efe6"></path>
<path class="land" d="M-188.2,749.3L150.6,699.4L203.3,679.4L301.2,679.4L376.5,674.4L436.7,654.5L455.5,609.6L463.1,564.7L448,534.7L406.6,529.7L368.9,519.8L323.8,489.8L263.5,439.9L188.2,375.1L112.9,310.2L52.7,255.3L82.8,235.3L150.6,275.3L225.9,335.1L301.2,410L353.9,461.9L399.1,474.8L451.8,444.9L512,370.1L553.4,320.2L609.9,280.2L700.2,250.3L768,230.3L828.2,140.5L880.9,50.7L896,-49.1L941.2,-148.9L956.2,-248.7L-188.2,-248.7Z" fill="#f2efe6"></path>
<path class="road" d="M726.6,774.2L741.6,804.2L756.7,821.1" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M745.4,784.2L790.6,777.2L847.1,769.2L903.5,764.3" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M768,809.2L779.3,834.1L790.6,859.1L801.9,889" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M756.7,804.2L760.5,839.1L760.5,869L756.7,894" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M768,794.2L790.6,804.2L813.2,819.1L843.3,839.1" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M704,724.3L790.6,689.4L903.5,659.5L1016.5,664.5" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M704,689.4L707.8,639.5L715.3,579.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M847.1,769.2L941.2,844.1L1046.6,909L1129.4,948.9" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M798.1,744.3L794.4,699.4L790.6,619.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path class="road" d="M775.5,884L828.2,869L880.9,854.1" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="M4" d="M730.4,792.6L791.7,697.4L899.8,676.1L1026.8,720.4L1095.2,760" fill="none" stroke="#e91e76" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="MARMARAY" d="M791.7,697.4L678.1,443.7L383.2,547.9L207.4,651.9" fill="none" stroke="#1d4ed8" stroke-width="5" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="M2" d="M207.4,651.9L268.9,584.9L311.9,475.4L360.3,417L457.6,315.2L469.7,171L509.5,55.6L646.9,10.8L667.8,-66.7" fill="none" stroke="#009944" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="T1" d="M383.2,547.9L374.1,478.6L420.6,430L485.2,385.4L509.8,358.2" fill="none" stroke="#004f7d" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="F1" d="M509.8,358.2L457.6,315.2" fill="none" stroke="#7c7358" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_KARAKOY" d="M734.9,772.2Q564.7,669.4 387.8,484.8" fill="none" stroke="#0369a1" stroke-width="5" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_EMINONU" d="M734.9,772.2Q542.1,709.4 365.2,524.7" fill="none" stroke="#0369a1" stroke-width="5" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="VAPUR_BESIKTAS" d="M734.9,772.2Q655.1,499.8 613.6,290.2" fill="none" stroke="#0369a1" stroke-width="5" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round"></path>
<path data-line="BUS_GZ1" d="M742.4,794.2L847.1,769.2L941.2,844.1L1046.6,909" fill="none" stroke="#b45309" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"></path>
</svg>
```

Noktalar (x,y): kadikoyIskele=734.9,772.2 · kadikoyM4=730.4,792.6 · ayrilik=791.7,697.4 · acibadem=899.8,676.1 · unalan=1026.8,720.4 · goztepeM4=1095.2,760 · uskudar=678.1,443.7 · sirkeci=383.2,547.9 · yenikapi=207.4,651.9 · vezneciler=268.9,584.9 · halic=311.9,475.4 · sishane=360.3,417 · taksim=457.6,315.2 · osmanbey=469.7,171 · sisli=509.5,55.6 · gayrettepe=646.9,10.8 · levent=667.8,-66.7 · karakoyT1=374.1,478.6 · tophane=420.6,430 · findikli=485.2,385.4 · kabatas=509.8,358.2 · karakoyIskele=387.8,484.8 · eminonuIskele=365.2,524.7 · besiktasIskele=613.6,290.2 · rihtim=742.4,794.2 · altiyol=777,813.2 · sogutlucesme=847.1,769.2 · kiziltoprak=941.2,844.1 · goztepe=1046.6,909 · moda=762,857.1 · user=762,821.1
