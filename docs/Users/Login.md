# Login

To view data for which you have read access, you first have to log in.

![Login to SciLog](img/login.png)

There are two types of accounts associated with SciLog: *User* and *Functional*.

In most cases you log in with your personal *User* account. *User* accounts are tied into the login system that is used by your institution, for example, Active Directory or an OIDC identity provider. You are able to log into the system using the same credentials you use on that account. This process is called *authentication* in IT tech terminology.

A *functional* account will primarily be used by instrument managers or beamline managers for automated tasks and ingests. The general "admin" user is also a functional account. Functional accounts and their passwords are stored within SciLog itself and are defined when the application starts.

When you log in, your user management system will assign groups (think of them as *roles*) to the logged-in user. These roles are the basis of authorization decisions, i.e. they define which parts of the logbooks and snippet data are visible to the authenticated user. The logic that defines which parts of the data you can see, is called "authorization" in IT terminology.



