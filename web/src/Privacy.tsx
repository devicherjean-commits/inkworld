export default function Privacy() {
  return (
    <div style={{
      maxWidth: 760, margin: '0 auto', padding: '48px 20px 80px',
      fontFamily: 'var(--serif, serif)', color: 'var(--ink, #2b2b2b)', lineHeight: 1.8,
    }}>
      <h1 style={{ fontSize: 26, marginBottom: 6 }}>隐私协议</h1>
      <p style={{ color: 'var(--ink-3, #999)', fontSize: 13, marginTop: 0 }}>
        墨界 InkWorld（以下简称「墨界」）重视你的隐私。本协议说明我们收集哪些信息、如何使用与保护，以及你拥有的权利。使用墨界即表示你同意本协议。
      </p>

      <h2 style={{ fontSize: 18, marginTop: 28 }}>一、我们收集的信息</h2>
      <p>为了让你能注册账号并随时同步自己的创作，我们会收集以下信息：</p>
      <ul>
        <li><b>账号信息</b>：你注册时填写的「用户名」和「密码」。密码<b>不会</b>以明文保存，而是经过「加盐哈希」处理（一种不可逆的加密方式），即使数据库被看到，他人也无法还原出你的密码。</li>
        <li><b>邮箱（选填）</b>：如果你在注册时填写了邮箱，它<b>仅用于</b>「找回密码」——当你忘记密码时，用它来验证身份、重置密码。我们不发送任何营销邮件，也不会把邮箱用于其他用途。</li>
        <li><b>创作内容</b>：你创建的所有条目、文件夹、人物关系网、时间轴，以及上传的图片等，都会保存在墨界的服务器上，并且只与<b>你自己的账号</b>关联。</li>
      </ul>

      <h2 style={{ fontSize: 18, marginTop: 28 }}>二、我们如何使用这些信息</h2>
      <ul>
        <li>账号信息仅用于：让你能登录、并在不同设备上同步属于你自己的世界。</li>
        <li>你的创作内容<b>默认只有你自己能看到</b>。只有当<b>你主动</b>生成分享链接时，被分享的内容才会对他人可见——且分享的范围完全由你控制（可加密、可设过期、可随时撤销）。</li>
      </ul>

      <h2 style={{ fontSize: 18, marginTop: 28 }}>三、我们如何保护</h2>
      <ul>
        <li>密码以加盐哈希形式存储，不保存明文。</li>
        <li>网站通过 HTTPS 加密传输，防止中间人窃取。</li>
        <li>不同账号的数据相互隔离，互不干扰。</li>
      </ul>

      <h2 style={{ fontSize: 18, marginTop: 28 }}>四、你的权利</h2>
      <ul>
        <li>你可随时在「账号菜单」中导出自己的全部数据作为备份。</li>
        <li>你可在「账号菜单」中<b>注销账号</b>，注销后我们会删除你的账号及其全部数据。</li>
        <li>如对本协议有任何疑问，可通过站内反馈或联系站长处获取说明。</li>
      </ul>

      <p style={{ marginTop: 28, color: 'var(--ink-3, #999)', fontSize: 13 }}>
        本协议可能在网站更新时调整，重大变更会在站内通知。墨界目前处于 Beta 测试阶段，功能和协议都会持续完善。
      </p>

      <div style={{ marginTop: 32 }}>
        <a href="#/" style={{ color: 'var(--mist-blue, #1a73e8)', textDecoration: 'none' }}>← 返回墨界</a>
      </div>
    </div>
  );
}
