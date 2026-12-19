(function(){
  function apply(){
    document.body.dataset.design=localStorage.getItem("eac-design")||"navy";
    document.body.classList.toggle("light",localStorage.getItem("eac-light")==="1");
    var b=localStorage.getItem("eac-bright")||"100";
    document.body.style.setProperty("--bright",b/100);
    var t=document.getElementById("themeToggle"); if(t)t.textContent=document.body.classList.contains("light")?"☀️":"🌙";
    var br=document.getElementById("brightness"); if(br)br.value=b;
    var bv=document.getElementById("brightnessVal"); if(bv)bv.textContent=b+"%";
    document.querySelectorAll(".design").forEach(function(d){d.classList.toggle("active",d.dataset.design===document.body.dataset.design);});
  }
  document.addEventListener("DOMContentLoaded",function(){
    apply();
    document.getElementById("themeToggle").addEventListener("click",function(){
      localStorage.setItem("eac-light",document.body.classList.contains("light")?"0":"1"); apply();
    });
    document.getElementById("settingsBtn").addEventListener("click",function(){
      var p=document.getElementById("settingsPanel");
      p.style.display=p.style.display==="none"?"block":"none";
    });
    document.querySelectorAll(".design").forEach(function(d){
      d.addEventListener("click",function(){localStorage.setItem("eac-design",d.dataset.design);apply();});
    });
    document.getElementById("brightness").addEventListener("input",function(e){
      localStorage.setItem("eac-bright",e.target.value);apply();
    });
  });
})();
